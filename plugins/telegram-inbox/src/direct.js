// Direct mode (contract section 17): this plugin reads the user's own bot from the Telegram Bot API, with the bot token
// kept in device storage. One owner, one device per bot. No DOM here. All writes run through the base class's single queue.

import { Controller } from "./controller.js";
import { canonicalLine, normalizeCode, parseCommand } from "./grammar.js";
import { replyLanguage, replyText } from "./replies.js";
import { makeTelegram, TelegramError, tokenShape } from "./telegram.js";

export const MSG_PREFIX = "direct.msg.";
export const MAX_WAITING = 100;
export const MAX_WAITING_BYTES = 128 * 1024;
const REFUSALS = new Set(["read-only", "failed", "not-found", "declined", "invalid"]);
const REPLIES_MAX = 200;
const REPLIES_DAYS = 30;
export const LEASE_MS = 20000;      // a frame killed without events leaves the lease behind: the next frame waits at most this long
export const HEARTBEAT_MS = 5000;   // the holder renews this often, also during a 15 s long poll
export const PAIR_MS = 10 * 60000;
export const MAX_WRONG = 5;
const BACKOFF_MIN_MS = 1000;
const BACKOFF_MAX_MS = 300000;
const REPLY_TRIES = 3;
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const enc = new TextEncoder();

/** The local inbox cannot take another message (17.4). */
class Full extends Error {}

const byReceived = (a, b) => (a.received < b.received ? -1 : a.received > b.received ? 1 : a.id < b.id ? -1 : 1);
const codeOf = (err) => (err && (err.code || err.message)) || "failed";
const bytes = (v) => enc.encode(JSON.stringify(v)).length;

/** A fresh pairing code: 8 Crockford base32 characters (contract 3.2). */
export function newPairCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => CODE_ALPHABET[x & 31]).join("");
}
export const showCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

export class DirectController extends Controller {
  /** opts as the base class, plus locale (the app's UI language for replies) and random (jitter source). */
  constructor(client, opts = {}) {
    super(client, opts);
    this.mode = "direct";
    this.locale = opts.locale ?? "en";
    this.random = opts.random ?? Math.random;
    this.frame = Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => x.toString(16).padStart(2, "0")).join("");
    this.token = null;
    this.bot = null;
    this.owner = null;
    this.pairing = null;
    this.replies = {};
    this.waitingBytes = new Map();
    this.halt = null;          // "webhook" | "conflict" | "revoked" | "net-off": polling stopped until the user acts
    this.connectError = null;  // "bad-token-shape" | "bad-token" | "net-off" | "offline"
    this.checking = false;
    this.offline = false;
    this.full = false;
    this.polling = false;
    this.running = false;
    this.delay = 0;
    this.fullReplied = new Set();
    this.holdsLease = false;
    // The heartbeat has its own wait, so tests that skip every sleep do not spin it; tests that drive it pass `beatSleep`.
    this.beatSleep = opts.beatSleep ?? (this.useTimers ? (ms) => new Promise((r) => setTimeout(r, ms)) : null);
    this.pairOnly = Boolean(opts.pairOnly); // the settings page: reads Telegram only while a pairing code is shown
    this.wantLoop = false;
    this.listening = false;  // a long-poll wait is on the way: the view says "Listening", not "Fetching"
    this.refreshing = false;
    this.manualWait = false;
    this.pollDone = null;
    this.finishPoll = null;
    this.suspended = false;  // the settings page: the mode is Bot host
  }

  get paired() { return this.state === "linked" || this.state === "offline"; }
  get pending() { return false; }
  get revoked() { return this.state === "revoked"; }
  get account() { return this.owner; }
  set account(_v) { /* the base class sets it; direct mode keeps its own state */ }

  /** The settings state of 17.8. */
  get state() {
    if (!this.token) return this.checking ? "checking" : this.connectError ?? "no-token";
    if (this.halt) return this.halt;
    if (!this.owner) return "pairing";
    return this.offline ? "offline" : "linked";
  }

  // -- storage ----------------------------------------------------------------------------------

  async load(key) {
    for (let t = 0; ; t++) {
      try { return await super.load(key); } catch (err) {
        if (err.code === "rate-limited" && t < 4) { await this.sleep(500 * (t + 1)); continue; }
        throw err;
      }
    }
  }

  async start({ loop = false } = {}) {
    this.wantLoop = loop;
    const prefs = await this.load("prefs");
    this.prefs = { ...this.prefs, ...(prefs && typeof prefs === "object" ? prefs : {}) };
    await this.loadPlacements();
    await this.reloadState();
    await this.syncItems({ notes: true });
    this.emit();
    if (loop) this.run();
  }

  /**
   * Reads what other frames may have changed (token, bot, owner, pairing, reply map, prefs, placements) from storage.
   * Every decision about an update runs on this fresh state, so correctness does not depend on a timer or the lease.
   */
  async reloadState() {
    const token = (await this.load("direct.token")) ?? null;
    if (token !== this.token || (token && !this.tg)) this.tg = token ? makeTelegram(this.client, token) : null;
    this.token = token;
    this.bot = (await this.load("direct.bot")) ?? null;
    this.owner = (await this.load("direct.owner")) ?? null;
    this.pairing = (await this.load("direct.pairing")) ?? null;
    this.replies = (await this.load("direct.replies")) ?? {};
    const prefs = await this.load("prefs");
    if (prefs && typeof prefs === "object") this.prefs = { ...this.prefs, ...prefs };
    await this.loadPlacements();
  }

  dispose() {
    super.dispose();
    this.running = false;
    return this.releaseLease();
  }

  /** Reads the waiting messages: adds the ones other frames wrote, drops the ones that are gone. */
  async syncItems({ notes = false } = {}) {
    const { keys } = await this.client.call("storage.list", { prefix: MSG_PREFIX, scope: "device" });
    const known = new Map(this.items.map((i) => [i.id, i]));
    const sizes = new Map();
    const next = [];
    for (const key of keys) {
      const id = key.slice(MSG_PREFIX.length);
      let entry = known.get(id);
      if (entry) { sizes.set(id, this.waitingBytes.get(id) ?? bytes(entry.message)); next.push(entry); continue; }
      const stored = await this.load(key);
      if (!stored || typeof stored !== "object") continue;
      sizes.set(id, bytes(stored));
      entry = this.makeItem(stored);
      next.push(entry);
    }
    this.waitingBytes = sizes;
    this.items = next.sort(byReceived);
    if (notes) { try { await this.loadNotes(); } catch { /* the view shows choices without titles */ } }
    for (const it of this.items) this.resolve(it);
    this.full = this.items.length >= MAX_WAITING;
  }

  makeItem(message) {
    return {
      id: message.id, seq: 0, received: message.received, claim: null, choice: null, status: "ok", code: null, message,
      error: null, manual: false, selected: null, picks: {},
    };
  }

  // -- connecting (settings) --------------------------------------------------------------------

  /** Checks the token (shape first, no request for a bad one), then saves it. The text is never kept or shown again. */
  connect(text) {
    return this.enqueue(async () => {
      this.connectError = null;
      const token = tokenShape(text);
      if (!token) { this.connectError = "bad-token-shape"; this.emit(); return; }
      this.checking = true;
      this.emit();
      let me;
      try {
        me = await makeTelegram(this.client, token).call("getMe");
      } catch (err) {
        this.checking = false;
        this.connectError = err.kind === "net-off" ? "net-off" : err.kind === "api" ? "bad-token" : "offline";
        this.emit();
        return;
      }
      this.checking = false;
      const bot = { id: me.id, username: me.username ?? "" };
      if (this.bot && this.bot.id !== bot.id) {
        this.owner = null;
        this.pairing = null;
        for (const k of ["direct.owner", "direct.pairing", "direct.offset"]) await this.drop(k);
      }
      this.token = token;
      this.bot = bot;
      this.tg = makeTelegram(this.client, token);
      this.halt = null;
      this.offline = false;
      await this.save("direct.token", token);
      await this.save("direct.bot", bot);
      await this.checkWebhook();
      if (!this.halt && !this.owner) await this.newPairing();
      this.emit();
    });
  }

  /** Looks for a webhook: a set one stops polling (state "webhook"). */
  async checkWebhook() {
    try {
      const info = await this.tg.call("getWebhookInfo");
      if (info && typeof info.url === "string" && info.url) this.halt = "webhook";
    } catch (err) { if (err.kind === "net-off") this.halt = "net-off"; }
  }

  async newPairing() {
    this.pairing = { code: newPairCode(), expires: this.now() + PAIR_MS, wrong: {} };
    await this.save("direct.pairing", this.pairing);
  }

  /** "New code" and "Link again". */
  makeCode() { return this.enqueue(async () => { if (this.token) await this.newPairing(); this.emit(); }); }

  cancelPair() {
    return this.enqueue(async () => { this.pairing = null; await this.drop("direct.pairing"); this.emit(); });
  }

  unlink() {
    return this.enqueue(async () => {
      this.owner = null;
      this.pairing = null;
      await this.drop("direct.owner");
      await this.drop("direct.pairing");
      this.emit();
    });
  }

  /** Deletes the token and what belongs to it. Waiting messages and maps stay (17.6). */
  removeToken() {
    return this.enqueue(async () => {
      for (const k of ["direct.token", "direct.bot", "direct.owner", "direct.pairing", "direct.offset", "direct.poller"]) await this.drop(k);
      this.holdsLease = false;
      this.token = this.bot = this.owner = this.pairing = this.tg = null;
      this.halt = null;
      this.offline = false;
      this.connectError = null;
      this.emit();
    });
  }

  /** After the user confirmed (the view names the bot). */
  removeWebhook() {
    return this.enqueue(async () => {
      try {
        await this.tg.call("deleteWebhook", { drop_pending_updates: false });
        this.halt = null;
        if (!this.owner && !this.pairing) await this.newPairing();
      } catch (err) { this.connectError = err.kind === "net-off" ? "net-off" : "offline"; }
      this.emit();
    });
  }

  /** "Try again": polling may start again. */
  retry() {
    this.halt = null;
    this.offline = false;
    this.failures = 0;
    this.delay = 0;
    this.error = null;
    this.emit();
    if (this.wantLoop && !this.running) this.run();
    return Promise.resolve();
  }

  // -- the lease: which frame of this app reads Telegram (17.5) ----------------------------------

  async acquireLease() {
    const cur = await this.load("direct.poller");
    const stale = !cur || cur.frame === this.frame || this.now() - Number(cur.at) > LEASE_MS || !(Number(cur.at) <= this.now() + LEASE_MS);
    if (!stale) { this.holdsLease = false; return false; }
    await this.save("direct.poller", { frame: this.frame, at: this.now() });
    const back = await this.load("direct.poller");
    this.holdsLease = back?.frame === this.frame;
    // The frame closed while the lease was being taken: give it straight back, so a closed frame never keeps it.
    if (this.disposed && this.holdsLease) { await this.releaseLease(); return false; }
    return this.holdsLease;
  }

  async releaseLease() {
    if (!this.holdsLease) return;
    this.holdsLease = false;
    try {
      const cur = await this.load("direct.poller");
      if (cur?.frame === this.frame) await this.drop("direct.poller");
    } catch { /* best effort: a value left behind runs out after LEASE_MS */ }
  }

  /** Renews the lease while a long poll waits, so a live holder never looks dead. Ends when the poll does. */
  async heartbeat(poll) {
    if (!this.beatSleep) return;
    while (this.polling && this.pollDone === poll) {
      await this.beatSleep(HEARTBEAT_MS);
      if (!this.polling || this.pollDone !== poll) return;
      try {
        await this.enqueue(async () => {
          if (!this.holdsLease || this.disposed) return;
          const cur = await this.load("direct.poller");
          if (cur?.frame === this.frame) await this.save("direct.poller", { frame: this.frame, at: this.now() });
        });
      } catch { /* the next beat tries again */ }
    }
  }

  // -- polling ----------------------------------------------------------------------------------

  /** Whether this frame should talk to Telegram now. */
  get eligible() {
    if (!this.token || this.halt || this.full || this.disposed || this.suspended) return false;
    if (this.owner) return !this.pairOnly;
    return Boolean(this.pairing) && this.pairing.expires > this.now();
  }

  /** The delay before the next try after failures: 1 s doubling to 5 min, plus or minus 20 % (17.1). */
  backoffMs() {
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** Math.max(0, this.failures - 1));
    return Math.round(base * (0.8 + 0.4 * this.random()));
  }

  /**
   * One getUpdates call and the processing of its answer. Returns "ok", "idle" (nothing to do or another frame reads),
   * "halted" or "failed". `timeout` is the long-poll time in seconds.
   */
  async pollOnce(opts = {}) {
    if (this.polling || this.disposed) return "idle";
    if (this.manualWait && !opts.manual) return "idle"; // a Refresh is waiting for the poll on the way: it goes next
    try {
      await this.enqueue(() => this.reloadState());
      if (!this.eligible) return "idle";
      if (!(await this.acquireLease())) return "idle";
    } catch (err) {
      // A storage error before the call: nothing was read from Telegram, so the offset is unchanged. Try again later.
      this.error = codeOf(err);
      this.failures += 1;
      this.delay = this.backoffMs();
      return "failed";
    }
    return this.pollLocked(opts);
  }

  async pollLocked({ timeout = 15 } = {}) {
    this.polling = true;
    // An idle long-poll wait is "listening", not "fetching": only a check that does not wait (Refresh, Fetch now) or the
    // processing of a batch counts as fetching.
    this.listening = timeout > 0;
    this.fetching = timeout === 0;
    const poll = this.pollDone = new Promise((resolve) => { this.finishPoll = resolve; });
    this.emit();
    this.heartbeat(poll).catch(() => {});
    try {
      const offset = await this.load("direct.offset");
      let updates;
      try {
        updates = await this.tg.call("getUpdates", { ...(Number.isInteger(offset) ? { offset } : {}), limit: 100, timeout });
      } catch (err) {
        return await this.onPollError(err);
      }
      this.failures = 0;
      this.delay = 0;
      this.offline = false;
      this.error = null;
      this.lastFetch = this.now();
      this.listening = false;
      if (this.disposed) return "idle"; // the frame closed during the wait and gave the lease back: leave these updates, unconfirmed, for the next frame
      if (Array.isArray(updates) && updates.length) {
        this.fetching = true;
        this.emit();
        await this.enqueue(() => this.processUpdates(updates, this.token));
      }
      return "ok";
    } catch (err) {
      this.error = codeOf(err);
      this.delay = this.backoffMs();
      return "failed";
    } finally {
      this.polling = false;
      this.listening = false;
      this.fetching = false;
      this.finishPoll?.();
      this.emit();
    }
  }

  async onPollError(err) {
    if (!(err instanceof TelegramError)) throw err;
    this.error = err.kind === "api" ? String(err.code) : err.kind;
    if (err.kind === "net-off") { this.halt = "net-off"; return "halted"; }
    if (err.kind === "api" && (err.code === 401 || err.code === 404)) { this.halt = "revoked"; return "halted"; }
    if (err.kind === "api" && err.code === 409) {
      const cur = await this.load("direct.poller");
      if (cur && cur.frame !== this.frame && this.now() - Number(cur.at) <= LEASE_MS) { this.delay = 5000; return "idle"; }
      await this.checkWebhook();
      if (!this.halt) this.halt = "conflict";
      return "halted";
    }
    this.failures += 1;
    this.offline = true;
    this.delay = err.kind === "api" && err.code === 429 ? Math.max(1, err.retryAfter) * 1000 : this.backoffMs();
    return "failed";
  }

  /** The loop of a running Inbox view: poll, wait, poll. Stops when disposed. */
  async run() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.running && !this.disposed) {
        let r = "failed";
        try { r = await this.pollOnce(); } catch (err) { this.error = codeOf(err); this.delay = this.backoffMs(); }
        // Another frame (the hidden background one, while this view is open) holds the lease: show what it has stored.
        if (r === "idle" && !this.holdsLease) await this.followOthers().catch(() => {});
        let wait = r === "ok" ? 500 : Math.max(this.delay, r === "idle" ? 5000 : 0);
        if (r === "halted") wait = 5000;
        await this.sleep(wait);
      }
    } finally {
      this.running = false;
    }
  }

  /** Picks up the waiting messages another frame stored (or removed), and tells the view only when the list changed. */
  async followOthers() {
    if (this.polling || this.disposed) return;
    const before = this.items.map((i) => i.id).join();
    await this.enqueue(() => this.syncItems());
    if (this.items.map((i) => i.id).join() !== before) this.emit();
  }

  /** "Fetch now": reads the waiting messages from disk, and asks Telegram once without waiting (unless a poll is on the way). */
  async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    this.fetching = true;
    this.emit();
    try {
      try { await this.enqueue(() => this.syncItems({ notes: true })); } catch { /* shown by the next poll */ }
      await this.loadPlacements().catch(() => {});
      // The long poll on the way cannot be cut short (net.fetch has no abort), and a second getUpdates beside it would
      // break the single-reader rule. So the loop holds back, the poll ends by itself (15 s at most), and the check follows at once.
      this.manualWait = true;
      if (this.polling) await this.pollDone;
      await this.pollOnce({ timeout: 0, manual: true });
    } finally { this.manualWait = false; this.refreshing = false; this.fetching = false; }
    this.emit();
  }

  /** The hidden "Fetch now" frame: one fetch, then done. */
  async startOnce() {
    await this.start();
    await this.pollOnce({ timeout: 0 });
    await this.dispose();
  }

  // -- processing updates (17.4) ----------------------------------------------------------------

  async processUpdates(updates, tokenUsed = this.token) {
    await this.reloadState();
    // The token was removed or replaced while Telegram was answering: these updates belong to a bot we no longer serve.
    if (!this.token || this.token !== tokenUsed) return;
    await this.syncItems();
    let last = null;
    for (const u of updates) {
      try { await this.handleUpdate(u); } catch (err) {
        if (!(err instanceof Full)) throw err;
        // Everything before this update is durable; this one stays at Telegram until there is room.
        this.full = true;
        if (last !== null) await this.save("direct.offset", u.update_id);
        await this.replyOnce(u, "queue-full");
        return;
      }
      last = u.update_id;
    }
    if (last !== null) await this.save("direct.offset", last + 1);
  }

  async replyOnce(u, key) {
    const m = u.message;
    if (!m || this.fullReplied.has(u.update_id)) return;
    this.fullReplied.add(u.update_id);
    await this.reply(m, key);
  }

  async handleUpdate(u) {
    const m = u.message;
    if (!m || !m.chat || m.chat.type !== "private" || !m.from || m.from.is_bot) return; // other update types, chats, bots: dropped
    const isOwner = Boolean(this.owner) && this.owner.userId === m.from.id;
    const hasText = typeof m.text === "string";
    if (!hasText) { if (isOwner) await this.reply(m, "not-text"); return; }
    let replyCode;
    const rt = m.reply_to_message;
    if (rt && rt.from && rt.from.id === this.bot.id) {
      const ent = (rt.entities ?? []).find((e) => e.type === "code");
      replyCode = ent && typeof rt.text === "string" ? rt.text.slice(ent.offset, ent.offset + ent.length) : null;
    }
    const cmd = parseCommand(m.text, { botUsername: this.bot.username, replyCode });
    if (!this.owner) {
      if (cmd.kind === "pair") await this.handlePair(m, cmd);
      else if (cmd.kind === "help") await this.reply(m, "help");
      return;
    }
    if (!isOwner) { if (cmd.kind === "pair") await this.reply(m, "pair-not-allowed"); return; }
    switch (cmd.kind) {
      case "pair": return this.handlePair(m, cmd);
      case "unpair": return this.reply(m, "unpair-direct");
      case "help": return this.reply(m, "help");
      case "error": return this.reply(m, cmd.code);
      default: return this.storeMessage(m, cmd, rt);
    }
  }

  async handlePair(m, cmd) {
    const p = this.pairing; // read from storage at the start of this batch
    const uid = String(m.from.id);
    const tries = Number(p?.wrong?.[uid]) || 0;
    const live = p && p.expires > this.now();
    if (live && tries >= MAX_WRONG) return; // this sender used up its tries for this code: ignored until the code is renewed
    if (live && cmd.code && cmd.code === p.code) {
      this.owner = {
        userId: m.from.id, chatId: m.chat.id,
        name: [m.from.first_name, m.from.last_name].filter(Boolean).join(" ") || m.from.username || String(m.from.id),
        username: m.from.username ?? "",
      };
      this.pairing = null;
      await this.save("direct.owner", this.owner);
      await this.drop("direct.pairing");
      await this.reply(m, "pair-ok", { vars: { device: this.prefs.deviceName || this.defaultName } });
      return;
    }
    let key = "pair-bad-code";
    if (live) {
      // Count on the stored pairing, so a code another frame just made is never overwritten.
      const cur = (await this.load("direct.pairing")) ?? p;
      if (cur.code === p.code) {
        const n = (Number(cur.wrong?.[uid]) || 0) + 1;
        this.pairing = { ...cur, wrong: { ...(cur.wrong ?? {}), [uid]: n } };
        await this.save("direct.pairing", this.pairing);
        if (n >= MAX_WRONG) key = "pair-limit-direct";
      }
    }
    await this.reply(m, key);
  }

  async storeMessage(m, cmd, rt) {
    const id = `tg:${this.bot.id}:${m.chat.id}:${m.message_id}`;
    if (await this.load(`placed.${id}`)) return; // placed or discarded before (any frame): a replay
    if (cmd.kind === "reply" && rt) {
      const rep = this.replies[rt.message_id];
      if (rep) cmd = { ...cmd, ref: { message: rep.message, note: rep.note ?? null } };
    }
    const received = new Date(this.now()).toISOString();
    const message = {
      v: 1, id, source: "telegram", received, sent: new Date((Number(m.date) || 0) * 1000).toISOString(),
      lang: m.from.language_code ?? "", text: m.text, command: cmd, choice: null,
    };
    const item = this.makeItem(message);
    if (!this.notes.length) { try { await this.loadNotes(); } catch { /* resolved without titles: it waits */ } }
    this.resolve(item);
    const r = item.resolution;
    let note = null;
    if (this.prefs.autoPlace && (r.action === "append" || r.action === "create")) {
      try {
        note = await this.writeRetry(item, r.action === "append" ? { type: "append", note: r.note } : { type: "new", group: r.group, title: r.title });
        await this.recordPlacement(id, note);
        await this.recordHistory(item, r.action === "append" ? { type: "append", note: r.note } : { type: "new", group: r.group, title: r.title }, note);
        await this.removeWaiting(id);
      } catch (err) {
        // Only a refusal of the note write sends the message to the waiting list; any other failure stops here, so the offset stays.
        if (!REFUSALS.has(err.code)) throw err;
        item.error = codeOf(err); // a refused write: the message waits for the user's choice
        note = null;
      }
    }
    if (note === null) await this.putWaiting(item);
    const line = canonicalLine(cmd);
    const key = cmd.notice ? `saved-notice-${cmd.notice}` : line ? "saved-target" : "saved";
    const sent = await this.reply(m, key, { line: cmd.notice ? null : line });
    if (sent && typeof sent.message_id === "number") await this.rememberReply(sent.message_id, id, note);
  }

  /** Writes a waiting entry, or stops (Full) when the local inbox has no room (17.4). */
  async putWaiting(item) {
    const entry = item.message;
    const size = bytes(entry);
    const others = this.items.filter((i) => i.id !== entry.id);
    const total = [...this.waitingBytes].reduce((s, [id, n]) => (id === entry.id ? s : s + n), 0);
    if (others.length >= MAX_WAITING || total + size > MAX_WAITING_BYTES) throw new Full();
    try { await this.save(MSG_PREFIX + entry.id, entry); } catch (err) {
      if (err.code === "quota") throw new Full();
      throw err;
    }
    this.waitingBytes.set(entry.id, size);
    if (!this.items.some((i) => i.id === entry.id)) this.items.push(item);
    this.items.sort(byReceived);
    this.full = this.items.length >= MAX_WAITING;
  }

  async removeWaiting(id) {
    await this.drop(MSG_PREFIX + id);
    this.waitingBytes.delete(id);
    this.items = this.items.filter((i) => i.id !== id);
    this.full = this.items.length >= MAX_WAITING;
  }

  // -- replies (17.7) ---------------------------------------------------------------------------

  /** Sends a reply in the sender's language. Failures are retried a few times, then given up: a reply never blocks anything. */
  async reply(m, key, { vars, line } = {}) {
    const lang = replyLanguage(m.from?.language_code, this.locale);
    let text = replyText(key, lang, vars);
    const params = { chat_id: m.chat.id };
    if (line) {
      params.entities = [{ type: "code", offset: text.length + 1, length: line.length }];
      text = `${text}\n${line}`;
    }
    params.text = text;
    params.reply_parameters = { message_id: m.message_id, allow_sending_without_reply: true };
    params.link_preview_options = { is_disabled: true };
    for (let t = 0; t < REPLY_TRIES; t++) {
      try { return await this.tg.call("sendMessage", params); } catch (err) {
        if (!(err instanceof TelegramError)) return null;
        if (err.kind === "net-off" || (err.kind === "api" && [400, 401, 403, 404].includes(err.code))) return null;
        const wait = err.kind === "api" && err.code === 429 ? Math.min(30, Math.max(1, err.retryAfter)) * 1000 : 500 * 2 ** t;
        if (t + 1 < REPLY_TRIES) await this.sleep(wait);
      }
    }
    return null;
  }

  async rememberReply(botMessageId, message, note) {
    const cutoff = this.now() - REPLIES_DAYS * 86400000;
    const next = Object.entries(this.replies).filter(([, v]) => (v.at ?? 0) >= cutoff);
    next.push([String(botMessageId), { message, note, at: this.now() }]);
    this.replies = Object.fromEntries(next.slice(-REPLIES_MAX));
    await this.save("direct.replies", this.replies);
  }

  async setReplyNote(message, note) {
    let changed = false;
    for (const v of Object.values(this.replies)) if (v.message === message && v.note !== note) { v.note = note; changed = true; }
    if (changed) await this.save("direct.replies", this.replies);
  }

  // -- placing from the Inbox view (no claims or acks here) --------------------------------------

  async commit(item, w) {
    const note = await this.writeRetry(item, w);
    await this.recordPlacement(item.id, note);
    await this.recordHistory(item, w, note);
    await this.setReplyNote(item.id, note);
    await this.removeWaiting(item.id);
  }

  async finish(item, outcome, note) {
    await this.recordPlacement(item.id, note ?? null);
    await this.recordHistory(item, null, null);
    await this.removeWaiting(item.id);
  }

  takeOver() { return Promise.resolve(); }
}

export { normalizeCode };
