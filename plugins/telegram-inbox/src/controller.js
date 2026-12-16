// Inbox state and the talk with the host: pairing, fetch, claim -> place -> ack, device storage.
// No DOM here; the view subscribes with onChange. All writes run through one queue (one writer), so the
// order of claim, note write, placement record and ack never depends on timers or speed.

import { ApiError, makeApi, newToken, normalizeOrigin, sha256Hex } from "./api.js";
import { bytesFromBase64, newKeyPair, openEnvelope } from "./envelope.js";
import { bodyOf, knownGroups, optionsFor, resolveHint } from "./hints.js";

export const DEFAULT_INTERVAL_MIN = 5;
const PLACED = "placed.";
const PLACEMENTS_MAX = 500;
const PLACEMENTS_DAYS = 30;
const HISTORY = "history.";
export const HISTORY_MAX = 100;       // entries kept, newest first
export const HISTORY_BYTES = 40960;   // and at most this much storage (the device store holds 256 KiB in all)
const HISTORY_TEXT = 200;             // characters of the message kept
const POLL_MS = 2000;
const BACKOFF_BASE_MS = 30000;
const ACK_TRIES = 4;

export const SLOT = "host";
const DEFAULT_PREFS = { mode: null, origin: "", deviceName: "", autoPlace: true, intervalMin: DEFAULT_INTERVAL_MIN };

const codeOf = (err) => (err && (err.code || err.message)) || "failed";
const clip = (s, n) => [...String(s)].slice(0, n).join("");
const sizeOf = (v) => new TextEncoder().encode(JSON.stringify(v)).length;

export class Controller {
  /**
   * client: plugin RPC client. The host origin is the user's choice for the manifest slot "host" (net.requestOrigin).
   * opts: { now, sleep, timers (false in tests), deviceName, passive (the settings page: pairs, but never fetches or places) }.
   */
  constructor(client, opts = {}) {
    this.client = client;
    this.userOrigin = null;
    this.now = opts.now ?? (() => Date.now());
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.useTimers = opts.timers !== false;
    this.passive = Boolean(opts.passive);
    this.mode = "host";
    this.defaultName = opts.deviceName ?? "Postapad";
    this.prefs = { ...DEFAULT_PREFS };
    this.account = null;
    this.placements = [];
    this.history = [];
    this.items = [];
    this.notes = [];
    this.fetching = false;
    this.lastFetch = null;
    this.error = null;
    this.failures = 0;
    this.retryAfter = 0;
    this.pairError = null;
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.timer = 0;
    this.pollTimer = 0;
    this.opened = new Map();
    this.disposed = false;
  }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) { try { fn(); } catch { /* a view must not break the controller */ } } }
  enqueue(fn) {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => {});
    return run;
  }

  get paired() { return this.account?.status === "paired"; }
  get pending() { return this.account?.status === "pending"; }
  get revoked() { return this.account?.status === "revoked"; }

  // -- storage ----------------------------------------------------------------------------------

  async load(key) {
    const { value } = await this.client.call("storage.get", { key, scope: "device" });
    return value;
  }
  save(key, value) { return this.client.call("storage.set", { key, value, scope: "device" }); }
  drop(key) { return this.client.call("storage.delete", { key, scope: "device" }); }

  async start() {
    const prefs = await this.load("prefs");
    this.prefs = { ...DEFAULT_PREFS, ...(prefs && typeof prefs === "object" ? prefs : {}) };
    this.account = (await this.load("account")) ?? null;
    try { this.userOrigin = (await this.client.call("net.userOrigin", { slot: SLOT })).origin; } catch { this.userOrigin = null; }
    await this.loadPlacements();
    this.emit();
    if (this.paired) { if (!this.passive) await this.refresh(); }
    else if (this.pending) await this.resumePair();
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    clearTimeout(this.pollTimer);
  }

  async setPrefs(patch) {
    // Another frame (the settings page) may have changed prefs, the mode in particular: merge into the stored value.
    const stored = await this.load("prefs");
    this.prefs = { ...this.prefs, ...(stored && typeof stored === "object" ? stored : {}), ...patch };
    await this.save("prefs", this.prefs);
    this.schedule();
    this.emit();
  }

  // -- pairing ----------------------------------------------------------------------------------

  api() { return makeApi(this.client, this.account?.origin ?? this.prefs.origin, this.account?.token ?? null); }

  /** Starts pairing with the host at `origin`; shows the one-time code in `account.code`. */
  startPair(originText, deviceName) {
    return this.enqueue(async () => {
      this.pairError = null;
      let origin = normalizeOrigin(originText);
      if (!origin) { this.pairError = "bad-origin"; this.emit(); return; }
      try {
        // The app asks the user to confirm this exact origin in its own dialog.
        try { origin = (await this.client.call("net.requestOrigin", { slot: SLOT, origin })).origin; } catch (err) {
          this.pairError = err.code === "declined" ? "origin-declined" : err.code === "invalid" ? "bad-origin" : codeOf(err);
          this.emit();
          return;
        }
        this.userOrigin = origin;
        try { await makeApi(this.client, origin).info(); } catch (err) {
          // A just-granted origin is active only after the app restarts (the app answers unavailable); no network looks the same.
          this.pairError = err instanceof ApiError ? codeOf(err) : "restart-needed";
          this.emit();
          return;
        }
        const name = clip((deviceName || this.defaultName).trim() || this.defaultName, 64);
        const { identity, recipient } = await newKeyPair();
        const token = newToken();
        this.prefs = { ...this.prefs, origin, deviceName: name };
        this.account = { status: "pending", identity, recipient, token, origin, deviceName: name };
        await this.save("prefs", this.prefs);
        // Saved before the request, so a crash or a lost answer can resume with the same token.
        await this.save("account", this.account);
        await this.requestCode();
      } catch (err) {
        this.pairError = codeOf(err);
        this.account = null;
        await this.drop("account");
      }
      this.emit();
    });
  }

  async requestCode() {
    const a = this.account;
    const r = await this.api().pair(a.recipient, a.deviceName, await sha256Hex(a.token));
    this.account = { ...a, code: r.code, expires: r.expires };
    await this.save("account", this.account);
    this.schedulePoll();
  }

  resumePair() {
    return this.enqueue(async () => {
      try { await this.requestCode(); } catch (err) { this.pairError = codeOf(err); await this.clearAccount(); }
      this.emit();
    });
  }

  schedulePoll() {
    if (!this.useTimers || this.disposed) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => this.pollPair(), POLL_MS);
  }

  pollPair() {
    return this.enqueue(async () => {
      if (!this.pending) return;
      try {
        const r = await this.api().pairStatus();
        if (r.status === "paired") {
          const { code, expires, ...rest } = this.account;
          this.account = { ...rest, status: "paired", deviceId: r.device?.id ?? null, deviceName: r.device?.name ?? rest.deviceName, telegram: r.telegram ?? null };
          await this.save("account", this.account);
          this.emit();
          if (!this.passive) await this._refresh();
          return;
        }
        this.schedulePoll();
      } catch (err) {
        if (err instanceof ApiError && (err.code === "pairing-expired" || err.code === "too-many-devices")) {
          this.pairError = err.code;
          await this.clearAccount();
        } else this.schedulePoll();
      }
      this.emit();
    });
  }

  cancelPair() { return this.unpair({ force: true }); }

  async clearAccount() {
    clearTimeout(this.pollTimer);
    clearTimeout(this.timer);
    this.account = null;
    this.items = [];
    this.opened.clear();
    for (const p of this.placements) if (!p.id.startsWith("tg:")) await this.drop(PLACED + p.id);
    this.placements = this.placements.filter((p) => p.id.startsWith("tg:"));
    await this.drop("account");
  }

  /** Removes this device at the host and its key here. `force` removes it here even when the host cannot be reached. */
  unpair({ force = false } = {}) {
    return this.enqueue(async () => {
      if (!this.account) return;
      this.pairError = null;
      try {
        await this.api().removeDevice();
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 401) && !force) {
          this.pairError = "unpair-failed";
          this.emit();
          return;
        }
      }
      await this.clearAccount();
      this.emit();
    });
  }

  /** How many messages wait at the host for this device (at most 100), for the "switch to Direct" question. */
  async waitingCount() {
    if (!this.paired) return 0;
    try { return (await this.api().messages(0, 100)).messages.length; } catch { return 0; }
  }

  // -- fetching ---------------------------------------------------------------------------------

  refresh() { return this.enqueue(() => this._refresh()); }

  async _refresh() {
    if (!this.paired) return;
    this.fetching = true;
    this.emit();
    try {
      const api = this.api();
      const all = [];
      let after = 0;
      for (;;) {
        const r = await api.messages(after, 100);
        all.push(...r.messages);
        if (!r.more || !r.messages.length) break;
        after = r.messages[r.messages.length - 1].seq;
      }
      await this.loadNotes();
      await this.ingest(all);
      await this.settle();
      this.error = null;
      this.failures = 0;
      this.retryAfter = 0;
      this.lastFetch = this.now();
    } catch (err) {
      this.fail(err);
    }
    this.fetching = false;
    this.schedule();
    this.emit();
  }

  fail(err) {
    this.error = codeOf(err);
    if (err instanceof ApiError && err.status === 401) {
      this.account = { ...this.account, status: "revoked" };
      this.save("account", this.account).catch(() => {});
      return;
    }
    this.failures += 1;
    this.retryAfter = err instanceof ApiError ? err.retryAfter : 0;
  }

  /** Delay until the next fetch: the interval, or after failures a doubling backoff (never longer than the interval), with jitter. */
  nextDelay(random = Math.random()) {
    const interval = Math.max(1, this.prefs.intervalMin) * 60000;
    let ms = interval;
    if (this.failures > 0) ms = Math.min(interval, BACKOFF_BASE_MS * 2 ** (this.failures - 1));
    ms = Math.max(ms, this.retryAfter * 1000);
    return Math.round(ms * (0.8 + 0.4 * random));
  }

  schedule() {
    clearTimeout(this.timer);
    if (!this.useTimers || this.disposed || !this.paired || this.passive) return;
    this.timer = setTimeout(() => this.refresh(), this.nextDelay());
  }

  async loadNotes() {
    const notes = [];
    let cursor;
    do {
      const page = await this.client.call("notes.snapshot", cursor ? { cursor } : {});
      for (const n of page.notes) notes.push({ id: n.id, title: n.title ?? "", group: n.group ?? null, archived: Boolean(n.archived) });
      cursor = page.cursor;
    } while (cursor);
    this.notes = notes;
  }

  get placedMap() { return Object.fromEntries(this.placements.map((p) => [p.id, p.note])); }
  get groupList() { return knownGroups(this.notes); }
  get noteList() {
    return this.notes.filter((n) => !n.archived).sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
  }

  async ingest(list) {
    const next = [];
    for (const m of list) {
      let entry = this.opened.get(m.id);
      if (!entry) {
        let result;
        try { result = await openEnvelope(bytesFromBase64(m.envelope), this.account.identity); } catch { result = { ok: false, code: "corrupt" }; }
        entry = result.ok ? { ok: true, message: result.message } : { ok: false, code: result.code };
        this.opened.set(m.id, entry);
      }
      const prev = this.items.find((i) => i.id === m.id);
      const item = {
        id: m.id, seq: m.seq, received: m.received, claim: m.claim ?? null, choice: m.choice ?? null,
        status: entry.ok ? "ok" : "unreadable", code: entry.code ?? null, message: entry.message ?? null,
        error: prev?.error ?? null, manual: prev?.manual ?? false, selected: prev?.selected ?? null, picks: prev?.picks ?? {},
      };
      this.resolve(item);
      next.push(item);
    }
    for (const id of [...this.opened.keys()]) if (!list.some((m) => m.id === id)) this.opened.delete(id);
    this.items = next.sort((a, b) => a.seq - b.seq);
  }

  resolve(item) {
    if (item.status !== "ok") { item.resolution = null; item.options = []; return; }
    const m = item.message;
    const command = m.command && typeof m.command === "object" && typeof m.command.kind === "string"
      ? m.command : { kind: "plain", body: m.text };
    item.command = command;
    item.resolution = resolveHint({ command, choice: item.choice, placed: this.placedMap, notes: this.notes });
    item.options = optionsFor(item.resolution, command, this.notes);
    if (!item.options.some((o) => o.key === item.selected)) item.selected = item.options[0]?.key ?? null;
  }

  // -- placing ----------------------------------------------------------------------------------

  /**
   * Finishes recorded placements (a crash before the ack) and auto-places single-match targets. Claims and acks go
   * out in batches (the plugin API limits net.fetch to a few calls per second).
   */
  async settle() {
    const acks = [];
    const todo = [];
    for (const item of this.items) {
      if (item.status !== "ok") continue;
      const done = this.placements.find((p) => p.id === item.id);
      if (done) { todo.push({ item, done }); continue; }
      if (item.claim && !item.claim.self) continue;
      if (!this.prefs.autoPlace || item.manual || item.error) continue;
      const r = item.resolution;
      if (r.action === "append") todo.push({ item, w: { type: "append", note: r.note } });
      else if (r.action === "create") todo.push({ item, w: { type: "new", group: r.group, title: r.title } });
    }
    const claimed = new Set((await this.claimMany(todo.map((x) => x.item))).map((i) => i.id));
    for (const { item, done, w } of todo) {
      if (!claimed.has(item.id)) continue;
      if (done) { acks.push({ item, outcome: "placed", note: done.note }); continue; }
      try {
        const note = await this.writeRetry(item, w);
        await this.recordPlacement(item.id, note);
        await this.recordHistory(item, w, note);
        acks.push({ item, outcome: "placed", note });
      } catch (err) {
        // A refused note write belongs to the message; anything else is a link problem for the whole fetch (backoff).
        if (!err.fromWrite) { await this.ackMany(acks).catch(() => {}); throw err; }
        await this.api().release([item.id]).catch(() => {});
        item.claim = null;
        item.error = codeOf(err);
      }
    }
    await this.ackMany(acks);
  }

  /** Claim (unless held) and ack an already written message. */
  async finish(item, outcome, note) {
    if (!(await this.claimMany([item])).length) return;
    await this.recordHistory(item, null, null);
    await this.ackMany([{ item, outcome, note }]);
  }

  async claim(item, force = false) {
    return (await this.claimMany([item], force)).length === 1;
  }

  /** One claim request per 100 messages. Returns the items this device holds now. */
  async claimMany(items, force = false) {
    const held = [];
    for (let i = 0; i < items.length; i += 100) {
      const chunk = items.slice(i, i + 100);
      const res = (await this.api().claim(chunk.map((x) => x.id), force)).results ?? [];
      for (const item of chunk) {
        const r = res.find((x) => x.id === item.id);
        if (r?.status === "claimed") { item.claim = { self: true }; held.push(item); }
        else if (r?.status === "taken") item.claim = { self: false, name: r.by?.name ?? "", device: r.by?.device };
        else this.removeItem(item.id);
      }
    }
    return held;
  }

  /** Acks in batches; a lost answer or a 5xx is retried a few times with backoff, then left for the next fetch. */
  async ackMany(entries) {
    for (let i = 0; i < entries.length; i += 100) {
      const chunk = entries.slice(i, i + 100);
      const acks = chunk.map((e) => ({ id: e.item.id, outcome: e.outcome, ...(e.note ? { note: e.note } : {}) }));
      let res;
      for (let t = 0; ; t++) {
        try { res = (await this.api().ack(acks)).results ?? []; break; } catch (err) {
          if ((err instanceof ApiError && err.status < 500 && err.status !== 429) || t + 1 >= ACK_TRIES) throw err;
          await this.sleep(Math.min(BACKOFF_BASE_MS, 500 * 2 ** t));
        }
      }
      for (const e of chunk) {
        if (res.find((x) => x.id === e.item.id)?.status === "taken") e.item.claim = { self: false, name: "" };
        else this.removeItem(e.item.id);
      }
    }
  }

  removeItem(id) {
    this.items = this.items.filter((i) => i.id !== id);
    this.opened.delete(id);
  }

  async write(item, w) {
    const key = `inbox:${item.id}`;
    const body = bodyOf(item.message).replace(/\0/g, "");
    if (w.type === "append") {
      const r = await this.client.call("notes.append", { noteId: w.note, text: body, key });
      if (r.status !== "ok") throw Object.assign(new Error(r.status), { code: r.status });
      return w.note;
    }
    const title = w.title ? clip(w.title, 200) : null;
    const r = await this.client.call("notes.create", {
      notes: [{ title, body }], group: w.group ?? null, key, ...(w.createGroup ? { createGroup: true } : {}),
    });
    return r.ids[0];
  }

  /** write(), waiting out the plugin API's rate limit a few times. Errors of the write carry fromWrite. */
  async writeRetry(item, w) {
    for (let t = 0; ; t++) {
      try { return await this.write(item, w); } catch (err) {
        if (err.code === "rate-limited" && t < 4) { await this.sleep(1000 * (t + 1)); continue; }
        err.fromWrite = true;
        throw err;
      }
    }
  }

  async recordPlacement(id, note) {
    // One storage key per record, so two frames never overwrite each other's records.
    const rec = { note, at: this.now() };
    await this.save(PLACED + id, rec);
    this.placements = [...this.placements.filter((p) => p.id !== id), { id, ...rec }];
  }

  /**
   * Reads the placement records (one key each) into memory, from storage, so records of other frames count. An old
   * single-array record is moved to keys once. Records older than 30 days and the oldest beyond 500 are deleted.
   */
  async loadPlacements() {
    const old = await this.load("placements");
    if (Array.isArray(old)) {
      for (const p of old) if (p && typeof p.id === "string") await this.save(PLACED + p.id, { note: p.note ?? null, at: p.at ?? 0 });
      await this.drop("placements");
    }
    const { keys } = await this.client.call("storage.list", { prefix: PLACED, scope: "device" });
    const known = new Map(this.placements.map((p) => [p.id, p]));
    const next = [];
    for (const key of keys) {
      const id = key.slice(PLACED.length);
      let p = known.get(id);
      if (!p) {
        const rec = await this.load(key);
        if (!rec || typeof rec !== "object") continue;
        p = { id, note: rec.note ?? null, at: Number(rec.at) || 0 };
      }
      next.push(p);
    }
    const cutoff = this.now() - PLACEMENTS_DAYS * 86400000;
    next.sort((a, b) => a.at - b.at);
    const keep = next.filter((p) => p.at >= cutoff).slice(-PLACEMENTS_MAX);
    for (const p of next) if (!keep.includes(p)) await this.drop(PLACED + p.id);
    this.placements = keep;
    await this.loadHistory();
  }

  // -- history (processed messages) ---------------------------------------------------------------
  // One key per entry ("history.<message id>"), apart from the placement records ("placed.<id>") that make a replay
  // harmless: deleting history never touches those, so a deleted entry can never let a message be placed again.

  get senderName() { return this.account?.telegram?.name || this.account?.name || ""; }

  /** Keeps a record of a handled message. w: how it was placed ({type, note|group, title}), or null for a discard. Best effort. */
  async recordHistory(item, w, note) {
    try {
      if (!item?.message || this.history.some((x) => x.id === item.id)) return;
      const m = item.message;
      const rec = { text: clip(m.text ?? "", HISTORY_TEXT).replace(/\0/g, ""), from: clip(this.senderName, 64), received: item.received ?? m.received ?? "", note: note ?? null, at: this.now() };
      if (!w) rec.kind = "discarded";
      else if (w.type === "append") { rec.kind = "append"; rec.title = clip(this.notes.find((n) => n.id === w.note)?.title ?? "", 200); }
      else {
        rec.kind = "new";
        rec.title = clip(w.title || (bodyOf(m).split("\n").find((l) => l.trim()) ?? "").trim(), 80);
        rec.group = w.group ?? null;
      }
      try { await this.save(HISTORY + item.id, rec); } catch (err) {
        if (err.code !== "quota") throw err;
        await this.pruneHistory(Math.max(0, this.history.length - 20));
        await this.save(HISTORY + item.id, rec);
      }
      this.history = [...this.history, { id: item.id, ...rec }];
      await this.pruneHistory();
      this.emit();
    } catch { /* history is a convenience: it never stops a message from being placed */ }
  }

  /** Deletes the oldest entries beyond the cap (or beyond `max` entries when given). */
  async pruneHistory(max = HISTORY_MAX) {
    const sorted = [...this.history].sort((a, b) => a.at - b.at);
    let bytes = sorted.reduce((n, x) => n + sizeOf(x), 0);
    while (sorted.length && (sorted.length > max || bytes > HISTORY_BYTES)) {
      const old = sorted.shift();
      bytes -= sizeOf(old);
      await this.drop(HISTORY + old.id);
      this.history = this.history.filter((x) => x.id !== old.id);
    }
  }

  async loadHistory() {
    try {
      const { keys } = await this.client.call("storage.list", { prefix: HISTORY, scope: "device" });
      const known = new Map(this.history.map((x) => [x.id, x]));
      const next = [];
      for (const key of keys) {
        const id = key.slice(HISTORY.length);
        let x = known.get(id);
        if (!x) {
          const rec = await this.load(key);
          if (!rec || typeof rec !== "object") continue;
          x = { id, ...rec, at: Number(rec.at) || 0 };
        }
        next.push(x);
      }
      this.history = next;
      await this.pruneHistory();
    } catch { /* keep what is in memory */ }
  }

  /** Processed entries, newest first. */
  get processed() { return this.history.map((x, i) => [x, i]).sort((a, b) => b[0].at - a[0].at || b[1] - a[1]).map(([x]) => x); }

  deleteHistory(id) {
    return this.enqueue(async () => {
      await this.drop(HISTORY + id);
      this.history = this.history.filter((x) => x.id !== id);
      this.emit();
    });
  }

  clearHistory() {
    return this.enqueue(async () => {
      await this.loadHistory();
      for (const x of this.history) await this.drop(HISTORY + x.id);
      this.history = [];
      this.emit();
    });
  }

  /** Opens a note in the app (ui.openNote). */
  openNote(id) { return this.client.call("ui.openNote", { id }).catch(() => {}); }

  /** claim -> write -> record -> ack. The key "inbox:<id>" makes a repeat after a crash write nothing. */
  async commit(item, w) {
    if (!(await this.claimMany([item])).length) return;
    let note;
    try { note = await this.writeRetry(item, w); } catch (err) {
      await this.api().release([item.id]).catch(() => {});
      item.claim = null;
      throw err;
    }
    await this.recordPlacement(item.id, note);
    await this.recordHistory(item, w, note);
    await this.ackMany([{ item, outcome: "placed", note }]);
  }

  /** Runs one user decision on one message: marks it manual, clears its error, and shows a failure on the card. */
  decide(id, act) {
    return this.enqueue(async () => {
      const item = this.items.find((i) => i.id === id);
      if (!item) return;
      item.manual = true;
      item.error = null;
      try { await act(item); } catch (err) {
        item.error = codeOf(err);
        if (err instanceof ApiError && err.status === 401) this.fail(err);
      }
      this.emit();
    });
  }

  /** The user's choice for one message: an option key from item.options, plus item.picks for "pick" options. */
  choose(id, optionKey) {
    return this.decide(id, async (item) => {
      const o = item.options.find((x) => x.key === optionKey);
      if (!o) throw new Error("invalid");
      if (o.type === "discard") { await this.finish(item, "discarded"); }
      else if (o.type === "append") await this.commit(item, { type: "append", note: o.note });
      else if (o.type === "pickNote") {
        if (!item.picks.note) throw new Error("pick-note");
        await this.commit(item, { type: "append", note: item.picks.note });
      } else if (o.type === "newIn") {
        if (item.picks.group === undefined || item.picks.group === "") throw new Error("pick-group");
        await this.commit(item, { type: "new", group: item.picks.group, title: o.title });
      } else if (o.type === "createGroup") await this.commit(item, { type: "new", group: o.group, title: o.title, createGroup: true });
      else await this.commit(item, { type: "new", group: o.group ?? null, title: o.title });
    });
  }

  /** "New note" button: a new note in `group` ("" or null for none). `create` makes the group first (the app asks to confirm). */
  placeNew(id, group, { create = false } = {}) {
    return this.decide(id, async (item) => {
      const title = item.options.find((o) => o.title !== undefined)?.title ?? null;
      const g = group === "" || group === undefined ? null : group;
      await this.commit(item, { type: "new", group: g, title, ...(create && g ? { createGroup: true } : {}) });
    });
  }

  /** "Add to note" button: append to a note that is not archived. */
  placeAppend(id, noteId) {
    return this.decide(id, async (item) => {
      if (!this.notes.some((n) => n.id === noteId && !n.archived)) throw new Error("invalid");
      await this.commit(item, { type: "append", note: noteId });
    });
  }

  /** Discards a message that cannot be read (or any message). */
  discard(id) {
    return this.enqueue(async () => {
      const item = this.items.find((i) => i.id === id);
      if (!item) return;
      try { await this.finish(item, "discarded"); } catch (err) { item.error = codeOf(err); }
      this.emit();
    });
  }

  /** Moves the claim of a message held by another device to this one (an explicit user action). */
  takeOver(id) {
    return this.enqueue(async () => {
      const item = this.items.find((i) => i.id === id);
      if (!item) return;
      try { await this.claim(item, true); } catch (err) { item.error = codeOf(err); }
      this.emit();
    });
  }

  setSelected(id, key) { const i = this.items.find((x) => x.id === id); if (i) i.selected = key; }
  setPick(id, what, value) { const i = this.items.find((x) => x.id === id); if (i) i.picks = { ...i.picks, [what]: value }; }
}
