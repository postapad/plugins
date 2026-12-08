// Board state and the talk with the host: snapshot, change stream, guarded writes, plugin storage.
// No DOM here. The view subscribes with `onChange` and asks `columns()` for what to draw.

import {
  BUILTIN_KEYS, OTHER, buildColumns, defaultBoard, insertAt, normalizeBoard, planMove, readKeyValue,
  stepDone, stepOp,
} from "./model.js";

const BOARDS_KEY = "boards";
const layoutKey = (id) => `layout:${id}`;
const mirrorKey = (key) => `mirror:${key}`;
const SETTLE_MS = 2500;
const MAX_ORDER = 500;

export async function loadBoards(client) {
  const { value } = await client.call("storage.get", { key: BOARDS_KEY });
  const list = value && Array.isArray(value.boards) ? value.boards.slice(0, 50).map(normalizeBoard) : [];
  const fresh = list.length === 0;
  if (fresh) list.push(defaultBoard());
  const active = list.some((b) => b.id === value?.active) ? value.active : list[0].id;
  // Keep the first board's id stable across reloads.
  if (fresh) await client.call("storage.set", { key: BOARDS_KEY, value: { boards: list, active } });
  return { boards: list, active };
}

export async function addBoard(client, name) {
  const s = await loadBoards(client);
  const board = defaultBoard(name);
  s.boards.push(board);
  await client.call("storage.set", { key: BOARDS_KEY, value: { boards: s.boards, active: board.id } });
  return board;
}

export class Controller {
  constructor(client) {
    this.client = client;
    this.boards = [];
    this.active = null;
    this.notes = new Map();
    this.itemsByNote = new Map();
    this.layout = { order: {}, collapsed: [] };
    this.mirror = {};
    this.overrides = new Map();
    this.toast = null;
    this.ready = false;
    this.error = null;
    this.rev = null;
    this.listeners = new Set();
    this.waiters = new Set();
    this.queue = Promise.resolve();
    this.buffer = null;
    this.refreshing = null;
    this.toastSeq = 0;
    this.off = [];
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  #emit() {
    for (const w of [...this.waiters]) w();
    for (const l of [...this.listeners]) l();
  }

  get board() {
    return this.boards.find((b) => b.id === this.active) ?? this.boards[0];
  }

  columns() {
    return buildColumns(this.board, {
      notes: this.notes, itemsByNote: this.itemsByNote, mirror: this.mirror,
      order: this.layout.order, collapsed: this.layout.collapsed, overrides: this.overrides,
    });
  }

  say(key) {
    this.toast = { id: ++this.toastSeq, key };
    this.#emit();
  }

  // ---- loading -------------------------------------------------------------------------------

  async start() {
    this.off.push(this.client.on("notes.changed", (d) => this.#delta(d)));
    this.off.push(this.client.on("visibility", (d) => { if (d.visible) void this.reloadBoards(); }));
    await this.reloadBoards();
    this.buffer = [];
    try {
      await this.client.call("notes.subscribe", {});
      await this.#snapshot();
    } catch (e) {
      this.error = e?.code ?? "failed";
    }
    const pending = this.buffer;
    this.buffer = null;
    for (const d of pending) this.#applyDelta(d, false);
    this.ready = true;
    this.#emit();
  }

  stop() {
    for (const o of this.off) o();
    this.off = [];
    return this.client.call("notes.unsubscribe", {}).catch(() => {});
  }

  async reloadBoards() {
    const s = await loadBoards(this.client);
    this.boards = s.boards;
    if (!this.boards.some((b) => b.id === this.active)) this.active = s.active;
    await this.#loadLayout();
    this.#emit();
  }

  async #loadLayout() {
    const board = this.board;
    const { value } = await this.client.call("storage.get", { key: layoutKey(board.id) });
    const v = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    this.layout = {
      order: v.order && typeof v.order === "object" && !Array.isArray(v.order) ? v.order : {},
      collapsed: Array.isArray(v.collapsed) ? v.collapsed.filter((x) => typeof x === "string") : [],
    };
    if (board.mode === "key") {
      const m = await this.client.call("storage.get", { key: mirrorKey(board.noteKey) });
      this.mirror = m.value && typeof m.value === "object" && !Array.isArray(m.value) ? m.value : {};
    }
  }

  async #snapshot() {
    const notes = new Map();
    const itemsByNote = new Map();
    let cursor;
    let rev = null;
    do {
      const page = await this.client.call("notes.snapshot", cursor ? { cursor, limit: 1000 } : { limit: 1000 });
      rev = page.rev;
      for (const n of page.notes) notes.set(n.id, n);
      for (const it of page.items) {
        if (!itemsByNote.has(it.noteId)) itemsByNote.set(it.noteId, []);
        itemsByNote.get(it.noteId).push(it);
      }
      cursor = page.cursor ?? undefined;
    } while (cursor);
    this.notes = notes;
    this.itemsByNote = itemsByNote;
    this.rev = rev;
    this.error = null;
  }

  /** Re-reads everything; calls made while one is running share it. */
  refresh() {
    this.refreshing ??= (async () => {
      try {
        await this.#snapshot();
      } catch (e) {
        this.error = e?.code ?? "failed";
      } finally {
        this.refreshing = null;
        this.#emit();
      }
    })();
    return this.refreshing;
  }

  #delta(d) {
    if (this.buffer) this.buffer.push(d);
    else this.#applyDelta(d, true);
  }

  #applyDelta(d, checkGap) {
    const gap = checkGap && this.rev !== null && d.fromRev !== this.rev;
    for (const id of d.removed) {
      this.notes.delete(id);
      this.itemsByNote.delete(id);
    }
    const touched = new Set();
    for (const n of d.notes) {
      this.notes.set(n.id, n);
      touched.add(n.id);
    }
    for (const id of touched) this.itemsByNote.set(id, []);
    for (const it of d.items) {
      if (!this.itemsByNote.has(it.noteId)) this.itemsByNote.set(it.noteId, []);
      this.itemsByNote.get(it.noteId).push(it);
    }
    this.rev = d.rev;
    this.#emit();
    if (gap) void this.refresh();
  }

  #findItem(noteId, line) {
    return (this.itemsByNote.get(noteId) ?? []).find((i) => i.line === line) ?? null;
  }

  #waitFor(pred, ms = SETTLE_MS) {
    return new Promise((resolve) => {
      if (pred()) return resolve(true);
      let timer;
      const check = () => {
        if (!pred()) return;
        clearTimeout(timer);
        this.waiters.delete(check);
        resolve(true);
      };
      timer = setTimeout(() => {
        this.waiters.delete(check);
        resolve(false);
      }, ms);
      this.waiters.add(check);
    });
  }

  // ---- layout ----------------------------------------------------------------------------------

  async #saveLayout() {
    const keep = new Set();
    for (const col of this.columns()) for (const c of col.cards) { keep.add(c.key); keep.add(c.alias); }
    const order = {};
    for (const [col, keys] of Object.entries(this.layout.order)) {
      const kept = keys.filter((k) => keep.has(k)).slice(0, MAX_ORDER);
      if (kept.length) order[col] = kept;
    }
    this.layout.order = order;
    try {
      await this.client.call("storage.set", {
        key: layoutKey(this.board.id), value: { order, collapsed: this.layout.collapsed },
      });
    } catch { /* layout is a convenience; a full quota must not break the board */ }
  }

  async toggleCollapsed(colId) {
    const c = this.layout.collapsed;
    this.layout.collapsed = c.includes(colId) ? c.filter((x) => x !== colId) : [...c, colId];
    this.#emit();
    await this.#saveLayout();
  }

  // ---- moves ---------------------------------------------------------------------------------

  /** Moves a card to a column and position; returns after the write settled or snapped back. */
  move(cardKey, toId, toIndex) {
    const run = this.queue.then(() => this.#move(cardKey, toId, toIndex));
    this.queue = run.catch(() => {});
    return run;
  }

  async #move(cardKey, toId, toIndex) {
    const cols = this.columns();
    const from = cols.find((c) => c.cards.some((x) => x.key === cardKey));
    const card = from?.cards.find((x) => x.key === cardKey);
    const to = cols.find((c) => c.id === toId);
    if (!card || !from || !to) return "gone";
    const plan = planMove(this.board, card, from.id, toId);
    if (plan.error) {
      this.say(plan.error);
      return "refused";
    }
    const visible = to.cards.map((c) => c.key);
    // A line that gets rewritten has no stable fingerprint yet, so its slot is kept under an alias.
    const token = plan.steps.length > 0 ? card.alias : card.key;
    this.layout.order[toId] = insertAt(visible, token, toIndex, card.key);
    if (from.id !== toId) {
      this.layout.order[from.id] = (this.layout.order[from.id] ?? from.cards.map((c) => c.key)).filter(
        (k) => k !== card.key && k !== card.alias,
      );
    }
    if (plan.steps.length === 0) {
      this.#emit();
      await this.#saveLayout();
      return "ok";
    }
    this.overrides.set(cardKey, toId);
    this.#emit();
    const outcome = await this.#runSteps(card, plan.steps);
    this.overrides.delete(cardKey);
    if (outcome === "ok") {
      // The line has its new fingerprint now; keep the position under it.
      const item = card.fp ? this.#findItem(card.noteId, card.line) : null;
      if (item) {
        for (const [col, keys] of Object.entries(this.layout.order)) {
          this.layout.order[col] = keys.map((k) => (k === card.alias ? item.fp : k));
        }
      }
      this.#emit();
      await this.#saveLayout();
      return "ok";
    }
    delete this.layout.order[toId];
    this.#emit();
    await this.#loadLayout().catch(() => {});
    this.#emit();
    return outcome;
  }

  async #runSteps(card, steps) {
    try {
      for (let i = 0; i < steps.length; i++) {
        const step = steps[i];
        const note = this.notes.get(card.noteId);
        const item = card.fp ? this.#findItem(card.noteId, card.line) : null;
        if (!note || (card.fp && !item)) return await this.#snapBack("stale");
        const res = await this.client.call("items.apply", {
          noteId: card.noteId, noteRev: note.rev, ops: [stepOp(step, i === 0 ? card.fp : item ? item.fp : null)],
        });
        if (res.status !== "ok") return await this.#snapBack(res.status);
        if (step.kind === "keys") {
          await this.#afterKeys(card, step);
        } else {
          const ok = await this.#waitFor(() => {
            const it = this.#findItem(card.noteId, card.line);
            return !!it && stepDone(step, it, card);
          });
          if (!ok) return await this.#snapBack("stale");
        }
      }
      return "ok";
    } catch {
      return await this.#snapBack("failed");
    }
  }

  async #afterKeys(card, step) {
    const board = this.board;
    if (board.mode === "key" && !BUILTIN_KEYS.includes(step.key)) {
      // The host does not report custom keys, so the plugin keeps its own copy of what it wrote.
      this.mirror = { ...this.mirror };
      if (step.value === null) delete this.mirror[card.noteId];
      else this.mirror[card.noteId] = step.value;
      await this.client.call("storage.set", { key: mirrorKey(step.key), value: this.mirror }).catch(() => {});
    } else {
      const want = step.value === null && (step.key === "pinned" || step.key === "archived") ? "false" : step.value;
      await this.#waitFor(() => {
        const n = this.notes.get(card.noteId);
        return !!n && readKeyValue(n, step.key, this.mirror) === want;
      });
    }
  }

  async #snapBack(status) {
    this.say(status === "read-only" ? "readOnly" : status === "failed" ? "failed" : "refreshed");
    if (status !== "read-only") await this.refresh();
    return status;
  }

  // ---- boards and cards ----------------------------------------------------------------------------

  async #saveBoards() {
    await this.client.call("storage.set", {
      key: BOARDS_KEY, value: { boards: this.boards, active: this.active },
    });
  }

  async selectBoard(id) {
    if (!this.boards.some((b) => b.id === id)) return;
    this.active = id;
    this.overrides.clear();
    await this.#loadLayout();
    this.#emit();
    await this.#saveBoards();
  }

  async newBoard(name = "Board") {
    const board = defaultBoard(name);
    this.boards.push(board);
    this.active = board.id;
    await this.#loadLayout();
    this.#emit();
    await this.#saveBoards();
  }

  async saveBoard(raw) {
    const board = normalizeBoard(raw);
    this.boards = this.boards.map((b) => (b.id === board.id ? board : b));
    await this.#loadLayout();
    this.#emit();
    await this.#saveBoards();
  }

  async deleteBoard(id) {
    if (this.boards.length <= 1) return;
    this.boards = this.boards.filter((b) => b.id !== id);
    await this.client.call("storage.delete", { key: layoutKey(id) }).catch(() => {});
    if (this.active === id) this.active = this.boards[0].id;
    await this.#loadLayout();
    this.#emit();
    await this.#saveBoards();
  }

  canAdd(col) {
    const b = this.board;
    return b.mode !== "key" && col.id !== OTHER && !col.resolves && !!b.inbox && this.notes.has(b.inbox);
  }

  /** "+" in a column: appends a line to the inbox note; the change stream brings the card. */
  async addCard(colId, text) {
    const b = this.board;
    const col = columnsFor(b).find((c) => c.id === colId);
    const clean = text.replace(/[\r\n]+/g, " ").trim().slice(0, 1500);
    const note = b.inbox ? this.notes.get(b.inbox) : null;
    if (!clean || !col || !note) {
      if (!note) this.say("noInbox");
      return "refused";
    }
    const line = b.mode === "checkbox" ? `- [${colId === "done" ? "x" : " "}] ${clean}` : `- ${clean} [${col.label}]`;
    try {
      const res = await this.client.call("items.apply", { noteId: note.id, noteRev: note.rev, ops: [{ op: "appendItem", text: line }] });
      if (res.status === "ok") return "ok";
      this.say(res.status === "read-only" ? "readOnly" : "refreshed");
      if (res.status !== "read-only") await this.refresh();
      return res.status;
    } catch {
      this.say("failed");
      return "failed";
    }
  }

  open(card) {
    return this.client.call("ui.openNote", card.fp ? { id: card.noteId, fp: card.fp } : { id: card.noteId }).catch(() => {});
  }

  inboxChoices() {
    return [...this.notes.values()].filter((n) => !n.archived).sort((a, b) => a.title.localeCompare(b.title));
  }
}

function columnsFor(board) {
  return board.mode === "checkbox" ? [{ id: "open" }, { id: "done" }] : board.columns;
}
