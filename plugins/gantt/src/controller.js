// Gantt state and host traffic: loads the snapshot, follows changes, and writes dates with items.apply.
// `client` is { call(method, params), on(event, listener) } (the SDK client or shared/rpc.js).
import { applyPatch, buildRows } from "./model.js";
import { localDay } from "./dates.js";

export const DEFAULT_PREFS = { zoom: "week", groupBy: "note", hideDone: false };
const PREFS_KEY = "prefs";
const SETTLE_MS = 400;

export function createController({ client, now = () => new Date(), onChange = () => {}, onToast = () => {} }) {
  const state = {
    status: "loading", // loading | ready | denied | error
    rev: null,
    notes: new Map(),
    items: new Map(),
    prefs: { ...DEFAULT_PREFS },
  };
  const queues = new Map(); // noteId -> promise chain of writes
  const waiting = new Map(); // noteId -> resolve() of a write waiting for the host's change event
  let optimistic = new Map(); // rowId -> row shown instead of the stored one until the write is answered
  let loading = null;
  let again = false;
  let disposed = false;
  const offs = [];

  const today = () => localDay(now());
  const emit = () => { if (!disposed) onChange(); };

  async function loadPrefs() {
    try {
      const { value } = await client.call("storage.get", { key: PREFS_KEY });
      if (value && typeof value === "object") {
        const p = state.prefs;
        if (["day", "week", "month"].includes(value.zoom)) p.zoom = value.zoom;
        if (["note", "label", "topic"].includes(value.groupBy)) p.groupBy = value.groupBy;
        if (typeof value.hideDone === "boolean") p.hideDone = value.hideDone;
      }
    } catch { /* defaults */ }
  }

  async function readSnapshot() {
    const notes = new Map();
    const items = new Map();
    let cursor = null;
    let rev = null;
    do {
      const page = await client.call("notes.snapshot", cursor ? { cursor } : {});
      rev = page.rev;
      for (const n of page.notes) notes.set(n.id, n);
      for (const it of page.items) {
        let list = items.get(it.noteId);
        if (!list) items.set(it.noteId, (list = []));
        list.push(it);
      }
      cursor = page.cursor;
    } while (cursor);
    state.rev = rev;
    state.notes = notes;
    state.items = items;
  }

  /** (Re)loads the whole snapshot; overlapping calls collapse into one more load. */
  function refresh() {
    if (loading) { again = true; return loading; }
    loading = (async () => {
      try {
        do {
          again = false;
          await readSnapshot();
          state.status = "ready";
          optimistic = new Map();
        } while (again && !disposed);
      } catch (err) {
        state.status = err && err.code === "permission" ? "denied" : "error";
      } finally {
        loading = null;
        emit();
      }
    })();
    return loading;
  }

  function applyDelta(d) {
    if (state.status !== "ready" || loading || d.fromRev !== state.rev) { void refresh(); return; }
    for (const id of d.removed) { state.notes.delete(id); state.items.delete(id); }
    const byNote = new Map();
    for (const it of d.items) {
      let list = byNote.get(it.noteId);
      if (!list) byNote.set(it.noteId, (list = []));
      list.push(it);
    }
    for (const n of d.notes) {
      state.notes.set(n.id, n);
      state.items.set(n.id, byNote.get(n.id) ?? []);
    }
    state.rev = d.rev;
    for (const n of d.notes) {
      const w = waiting.get(n.id);
      if (w) w();
    }
    emit();
  }

  /** Resolves the fingerprint to write to; items keep their line when an earlier write changed their text. */
  function resolveTarget(row) {
    if (row.target === "note") return state.notes.has(row.noteId) ? "note" : null;
    const list = state.items.get(row.noteId) ?? [];
    return (list.find((i) => i.fp === row.target) ?? list.find((i) => i.line === row.line))?.fp ?? null;
  }

  async function write(row, patch) {
    const target = resolveTarget(row);
    const note = state.notes.get(row.noteId);
    if (!target || !note) return "stale";
    let result;
    try {
      result = await client.call("items.apply", { noteId: row.noteId, noteRev: note.rev, ops: [{ op: "setDates", target, ...patch }] });
    } catch {
      return "failed";
    }
    if (result.status === "ok") {
      note.rev = result.rev;
      // The change event carries the new fingerprint; wait for it so a following write finds its line.
      await new Promise((resolve) => {
        const t = setTimeout(resolve, SETTLE_MS);
        waiting.set(row.noteId, () => { clearTimeout(t); resolve(); });
      });
      waiting.delete(row.noteId);
    }
    return result.status;
  }

  return {
    state,
    today,
    rows: () => buildRows(state, today()).map((r) => optimistic.get(r.id) ?? r),

    async start() {
      await loadPrefs();
      offs.push(client.on("notes.changed", applyDelta));
      try {
        await client.call("notes.subscribe", {});
      } catch (err) {
        state.status = err && err.code === "permission" ? "denied" : "error";
        emit();
        return;
      }
      await refresh();
    },

    refresh,

    setPrefs(patch) {
      Object.assign(state.prefs, patch);
      void client.call("storage.set", { key: PREFS_KEY, value: { ...state.prefs } }).catch(() => {});
      emit();
    },

    /**
     * Writes new dates for a row. The chart shows them at once; if the host does not accept them the chart
     * reloads from the vault and reports why. Resolves with the host's status.
     */
    commit(row, patch) {
      if (!patch) return Promise.resolve("ok");
      optimistic.set(row.id, applyPatch(optimistic.get(row.id) ?? row, patch, today()));
      emit();
      const prev = queues.get(row.noteId) ?? Promise.resolve();
      const run = prev.then(async () => {
        const status = await write(row, patch);
        if (status !== "ok") {
          onToast(status);
          await refresh();
        } else {
          optimistic.delete(row.id);
          emit();
        }
        return status;
      });
      queues.set(row.noteId, run.catch(() => {}));
      return run;
    },

    dispose() {
      disposed = true;
      for (const off of offs) off();
      for (const w of waiting.values()) w();
    },
  };
}
