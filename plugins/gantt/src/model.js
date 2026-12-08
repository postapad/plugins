// Pure logic: rows, groups, bar shapes, date patches for drag/resize/keyboard, and the time axis.
import { dayOf, daysInMonth, diffDays, fromDays, stepValue, toDays, weekday, withDay } from "./dates.js";

export const ZOOMS = ["day", "week", "month"];
export const GROUPS = ["note", "label", "topic"];
/** Pixels per calendar day at each zoom level. */
export const PX_PER_DAY = { day: 36, week: 14, month: 4 };

/**
 * One row per dated note (frontmatter start/due) and per dated item line.
 * state: { notes: Map<id, NoteSummary>, items: Map<noteId, Item[]> }.
 */
export function buildRows(state, today) {
  const rows = [];
  for (const note of state.notes.values()) {
    if (note.archived) continue;
    if (note.start || note.due) {
      rows.push(makeRow({
        noteId: note.id, target: "note", line: -1, title: note.title, start: note.start, due: note.due,
        done: false, labels: note.labels, topics: note.topics, noteTitle: note.title,
      }, today));
    }
    for (const item of state.items.get(note.id) ?? []) {
      if (!item.start && !item.due) continue;
      rows.push(makeRow({
        noteId: note.id, target: item.fp, line: item.line, title: item.text, start: item.start, due: item.due,
        done: item.checked === true, labels: item.labels.map((l) => l.name), topics: note.topics, noteTitle: note.title,
      }, today));
    }
  }
  return rows;
}

function makeRow(r, today) {
  const start = dayOf(r.start);
  const due = dayOf(r.due);
  let shape;
  if (start && due) shape = "bar";
  else if (due) shape = "milestone";
  else shape = "open";
  const row = { ...r, id: `${r.noteId}:${r.target === "note" ? "note" : r.line}`, shape, kind: r.target === "note" ? "note" : "item" };
  const span = spanOf(row, today);
  row.from = span.from;
  row.to = span.to;
  return row;
}

/** Inclusive day span a row occupies: start..due; due alone is one day; start alone runs on to today. */
export function spanOf(row, today) {
  const start = dayOf(row.start);
  const due = dayOf(row.due);
  if (start && due) return start <= due ? { from: start, to: due } : { from: due, to: start };
  if (due) return { from: due, to: due };
  return { from: start, to: start > today ? start : today };
}

/** Groups rows by note (default), label or topic; hides finished checkboxes on request. */
export function groupRows(rows, { groupBy = "note", hideDone = false } = {}, noneTitle = "") {
  const groups = new Map();
  const put = (key, title, row) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, title, rows: [] }));
    g.rows.push(row);
  };
  for (const row of rows) {
    if (hideDone && row.done) continue;
    if (groupBy === "label" || groupBy === "topic") {
      const names = groupBy === "label" ? row.labels : row.topics;
      if (!names || names.length === 0) put("\u0000none", noneTitle, row);
      else for (const n of new Set(names)) put("n:" + n, n, row);
    } else {
      put(row.noteId, row.noteTitle, row);
    }
  }
  const sortRows = (g) => g.rows.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "note" ? -1 : 1) || a.from.localeCompare(b.from) || a.line - b.line);
  const list = [...groups.values()];
  list.forEach(sortRows);
  list.sort((a, b) => {
    if (a.key === "\u0000none") return 1;
    if (b.key === "\u0000none") return -1;
    return groupBy === "note" ? a.rows[0].from.localeCompare(b.rows[0].from) || a.title.localeCompare(b.title) : a.title.localeCompare(b.title);
  });
  return list;
}

// -- date patches -------------------------------------------------------------------------------

/** Patch fields only when they changed. Returns null for a no-op. */
function patchOf(row, start, due) {
  const patch = {};
  if (start !== undefined && start !== row.start) patch.start = start;
  if (due !== undefined && due !== row.due) patch.due = due;
  return Object.keys(patch).length ? patch : null;
}

/**
 * The dates after moving a row. mode: "move" shifts what the row has; "start" / "end" change one end.
 * `n` counts units of `unit` ("day" while dragging, the zoom unit from the keyboard).
 * Returns { start?, due? } with only the changed fields, or null when nothing changes.
 */
export function movePatch(row, mode, n, unit, today) {
  if (!n) return null;
  const start = row.start;
  const due = row.due;
  if (mode === "move") {
    if (row.shape === "bar") return patchOf(row, stepValue(start, n, unit), stepValue(due, n, unit));
    if (row.shape === "milestone") return patchOf(row, undefined, stepValue(due, n, unit));
    return patchOf(row, stepValue(start, n, unit), undefined);
  }
  if (mode === "end") {
    if (row.shape === "bar") {
      const next = stepValue(due, n, unit);
      const lo = dayOf(start);
      return patchOf(row, undefined, dayOf(next) < lo ? withDay(next, lo) : next);
    }
    if (row.shape === "open") {
      // The end of an open bar is today: a new due date is made from it, never before the start.
      const base = dayOf(start) > today ? dayOf(start) : today;
      const next = stepValue(base, n, unit);
      return patchOf(row, undefined, dayOf(next) < dayOf(start) ? dayOf(start) : next);
    }
    return null;
  }
  if (mode === "start") {
    if (row.shape === "bar") {
      const next = stepValue(start, n, unit);
      const hi = dayOf(due);
      return patchOf(row, dayOf(next) > hi ? withDay(next, hi) : next, undefined);
    }
    return null;
  }
  return null;
}

/** Row with the dates of a patch applied (for previews and optimistic updates). */
export function applyPatch(row, patch, today) {
  if (!patch) return row;
  const next = { ...row };
  if ("start" in patch) next.start = patch.start;
  if ("due" in patch) next.due = patch.due;
  const shaped = makeRow(next, today);
  return { ...row, start: shaped.start, due: shaped.due, shape: shaped.shape, from: shaped.from, to: shaped.to };
}

// -- keyboard -----------------------------------------------------------------------------------

/**
 * Maps a key event to what the chart does. Alt+Left/Right shifts one unit, Shift+Alt+Left/Right resizes the
 * end; Up/Down/Home/End move between rows; Enter opens the note. Anything else (null) is not handled here.
 */
export function keyAction(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (mod) return null;
  const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
  if (e.altKey && dir) return { type: e.shiftKey ? "resize" : "shift", n: dir };
  if (e.altKey) return null;
  switch (e.key) {
    case "ArrowUp": return { type: "focus", to: "prev" };
    case "ArrowDown": return { type: "focus", to: "next" };
    case "Home": return { type: "focus", to: "first" };
    case "End": return { type: "focus", to: "last" };
    case "ArrowLeft": return { type: "scroll", n: -1 };
    case "ArrowRight": return { type: "scroll", n: 1 };
    case "Enter": return { type: "open" };
    case "Escape": return { type: "cancel" };
    default: return null;
  }
}

// -- time axis ----------------------------------------------------------------------------------

/** First and last day shown: every row, today, and some room around them. */
export function axisRange(rows, today, zoom) {
  let lo = toDays(today);
  let hi = lo;
  for (const r of rows) {
    lo = Math.min(lo, toDays(r.from));
    hi = Math.max(hi, toDays(r.to));
  }
  const pad = zoom === "day" ? 5 : zoom === "week" ? 14 : 45;
  lo -= pad;
  hi += pad;
  const min = zoom === "day" ? 30 : zoom === "week" ? 90 : 365;
  if (hi - lo + 1 < min) hi = lo + min - 1;
  return { from: fromDays(lo), to: fromDays(hi), days: hi - lo + 1 };
}

/** Horizontal offset in days of a day string from the axis start. */
export const offsetDays = (range, day) => diffDays(day, range.from);

/**
 * Header cells: `top` is a band of months, `bottom` the ticks of the zoom level (days, week starts, month starts).
 * Each cell: { day, offset, span (days), key } with a parts hint for the label.
 */
export function axisCells(range, zoom) {
  const first = toDays(range.from);
  const last = toDays(range.to);
  const top = [];
  const bottom = [];
  for (let d = first; d <= last; ) {
    const day = fromDays(d);
    const left = daysInMonth(day) - Number(day.slice(8)) + 1;
    const span = Math.min(left, last - d + 1);
    top.push({ day, offset: d - first, span, key: day.slice(0, 7) });
    d += span;
  }
  if (zoom === "day") {
    for (let d = first; d <= last; d++) bottom.push({ day: fromDays(d), offset: d - first, span: 1, key: fromDays(d), weekend: weekday(fromDays(d)) >= 5 });
  } else if (zoom === "week") {
    for (let d = first; d <= last; ) {
      const day = fromDays(d);
      const span = Math.min(7 - weekday(day), last - d + 1);
      bottom.push({ day, offset: d - first, span, key: day });
      d += span;
    }
  } else {
    for (const c of top) bottom.push({ ...c });
  }
  return { top, bottom };
}

/** Pixel geometry of a row's mark. Milestones are one day wide; every mark is at least `min` pixels wide. */
export function barGeometry(row, range, ppd, min = 6) {
  const left = offsetDays(range, row.from) * ppd;
  const width = Math.max((offsetDays(range, row.to) - offsetDays(range, row.from) + 1) * ppd, min);
  return { left, width };
}

