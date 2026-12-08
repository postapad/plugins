// Pure board logic: board config, search-operator filter, grouping items or notes into columns, and the
// operations a drop needs. No DOM and no RPC here, so it is unit-testable on its own.

export const OTHER = "other";
export const NONE = "none";
export const MODES = ["labels", "checkbox", "key"];
export const BUILTIN_KEYS = ["color", "shape", "pinned", "archived", "topics", "start", "due"];
export const CHECKBOX_COLUMNS = [
  { id: "open", i18n: "open" },
  { id: "done", i18n: "done" },
];

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

export function newId(prefix) {
  return prefix + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
}

export function defaultBoard(name = "Board") {
  return {
    id: newId("b"),
    name,
    query: "",
    mode: "labels",
    columns: [
      { id: "c-todo", title: "todo", label: "todo", resolves: false },
      { id: "c-doing", title: "doing", label: "doing", resolves: false },
      { id: "c-done", title: "done", label: "done", resolves: true },
    ],
    noteKey: "status",
    inbox: null,
  };
}

/** Repairs a stored board config field by field; unknown input becomes defaults. */
export function normalizeBoard(raw) {
  const base = defaultBoard();
  const r = raw && typeof raw === "object" ? raw : {};
  const mode = MODES.includes(r.mode) ? r.mode : "labels";
  const columns = Array.isArray(r.columns)
    ? r.columns.slice(0, 30).map((c, i) => {
        const o = c && typeof c === "object" ? c : {};
        const label = str(o.label, 100);
        const value = str(o.value, 100);
        return {
          id: str(o.id, 40) || `c-${i}`,
          title: str(o.title, 60) || label || value,
          label,
          value,
          resolves: o.resolves === true,
        };
      })
    : base.columns;
  return {
    id: str(r.id, 40) || base.id,
    name: str(r.name, 60) || "Board",
    query: str(r.query, 300),
    mode,
    columns,
    noteKey: str(r.noteKey, 64) || "status",
    inbox: typeof r.inbox === "string" && r.inbox ? r.inbox : null,
  };
}

// ---- query (a small subset of the search operators) ---------------------------------------------

export function parseQuery(query) {
  const tokens = [];
  for (const m of String(query ?? "").matchAll(/(-?)(?:([a-z]+):)?("([^"]*)"|\S+)/gi)) {
    const val = (m[4] ?? m[3]).toLowerCase();
    if (val) tokens.push({ neg: m[1] === "-", op: m[2] ? m[2].toLowerCase() : "", val });
  }
  const wantsArchived = tokens.some((t) => t.op === "is" && t.val === "archived" && !t.neg);
  return (note, item) => {
    if (note.archived && !wantsArchived) return false;
    for (const t of tokens) {
      let hit;
      switch (t.op) {
        case "label":
          hit = (item ? item.labels.map((l) => l.name) : note.labels).some((n) => n.toLowerCase() === t.val);
          break;
        case "topic":
          hit = note.topics.some((n) => n.toLowerCase() === t.val);
          break;
        case "group":
          hit = note.group.toLowerCase().startsWith(t.val);
          break;
        case "title":
          hit = note.title.toLowerCase().includes(t.val);
          break;
        case "is":
          hit =
            t.val === "pinned" ? note.pinned
            : t.val === "archived" ? note.archived
            : t.val === "done" ? item?.checked === true
            : t.val === "open" ? item?.checked === false
            : false;
          break;
        default:
          hit = (note.title + " " + (item ? item.text : "")).toLowerCase().includes(t.val);
      }
      if (hit === t.neg) return false;
    }
    return true;
  };
}

// ---- grouping ---------------------------------------------------------------------------------

/** Value of a note key as the board sees it; custom keys come from the host's `keys` map when it reports one, else from the plugin's own mirror. */
export function readKeyValue(note, key, mirror) {
  switch (key) {
    case "color":
    case "shape":
    case "start":
    case "due":
      return note[key] ?? null;
    case "pinned":
    case "archived":
      return note[key] ? "true" : "false";
    case "topics":
      return note.topics[0] ?? null;
    default:
      return note.keys?.[key] ?? mirror?.[note.id] ?? null;
  }
}

/** The `setNoteKeys` value for a column value (null removes or resets the key). */
export function keyWriteValue(key, value) {
  if (key === "pinned" || key === "archived") return value === "true";
  if (key === "topics") return value === null ? [] : [value];
  return value;
}

export function columnsFor(board) {
  if (board.mode === "checkbox") return CHECKBOX_COLUMNS.map((c) => ({ ...c }));
  const cols = board.columns.map((c) => ({ ...c }));
  if (board.mode === "key") cols.push({ id: NONE, i18n: "none", value: null });
  return cols;
}

const aliasOf = (noteId, line) => `@${noteId}:${line}`;

function itemCard(item, note, extra) {
  return {
    key: item.fp,
    fp: item.fp,
    noteId: item.noteId,
    line: item.line,
    alias: aliasOf(item.noteId, item.line),
    text: item.text,
    title: note.title,
    due: item.due ?? note.due,
    color: note.color,
    labels: item.labels,
    checked: item.checked === true,
    ...extra,
  };
}

/**
 * Builds the visible columns. ctx: { notes: Map id->summary, itemsByNote: Map id->items[], mirror,
 * order: {colId: keys[]}, collapsed: string[], overrides: Map cardKey->colId }.
 */
export function buildColumns(board, ctx) {
  const cols = columnsFor(board).map((c) => ({ ...c, cards: [], collapsed: ctx.collapsed.includes(c.id) }));
  const byId = new Map(cols.map((c) => [c.id, c]));
  const other = { id: OTHER, i18n: "other", cards: [], collapsed: ctx.collapsed.includes(OTHER) };
  const matches = parseQuery(board.query);
  const chosen = board.columns;

  const place = (colId, card) => (byId.get(colId) ?? other).cards.push(card);

  if (board.mode === "key") {
    for (const note of ctx.notes.values()) {
      if (!matches(note, null)) continue;
      const v = readKeyValue(note, board.noteKey, ctx.mirror);
      const col = cols.find((c) => (c.id === NONE ? v === null : c.value === v));
      place(col ? col.id : OTHER, {
        key: note.id, fp: null, noteId: note.id, line: -1, alias: note.id, text: note.title, title: "",
        due: note.due, color: note.color, labels: [], checked: false,
      });
    }
  } else {
    for (const [noteId, items] of ctx.itemsByNote) {
      const note = ctx.notes.get(noteId);
      if (!note) continue;
      for (const item of items) {
        if (!matches(note, item)) continue;
        if (board.mode === "checkbox") {
          if (item.kind !== "checkbox") continue;
          place(item.checked ? "done" : "open", itemCard(item, note, {}));
          continue;
        }
        let hit = null;
        for (const strict of [true, false]) {
          for (const c of chosen) {
            const l = item.labels.find((x) => x.name === c.label && (!strict || x.resolved === c.resolves));
            if (l) { hit = { col: c, label: l }; break; }
          }
          if (hit) break;
        }
        if (hit) place(hit.col.id, itemCard(item, note, { label: hit.label.name, resolved: hit.label.resolved }));
        else if (item.labels.length > 0) {
          place(OTHER, itemCard(item, note, { label: item.labels[0].name, resolved: item.labels[0].resolved }));
        }
      }
    }
    const drop = new Set(chosen.map((c) => c.label));
    for (const col of [...cols, other]) {
      for (const card of col.cards) card.text = stripLabels(card.text, drop);
    }
  }

  // optimistic placement
  for (const [key, colId] of ctx.overrides) {
    for (const col of [...cols, other]) {
      const i = col.cards.findIndex((c) => c.key === key);
      if (i < 0) continue;
      const [card] = col.cards.splice(i, 1);
      (byId.get(colId) ?? other).cards.push(card);
      break;
    }
  }

  const out = other.cards.length > 0 ? [...cols, other] : cols;
  for (const col of out) {
    const order = ctx.order[col.id] ?? [];
    const rank = (c) => {
      const a = order.indexOf(c.key);
      const b = order.indexOf(c.alias);
      return a >= 0 ? a : b >= 0 ? b : Infinity;
    };
    const decorated = col.cards.map((c, i) => ({ c, i, r: rank(c) }));
    decorated.sort((x, y) => (x.r === y.r ? x.i - y.i : x.r - y.r));
    col.cards = decorated.map((d) => d.c);
  }
  return out;
}

/** Item text without the brackets of the chosen labels (`ship it [todo]` -> `ship it`). */
export function stripLabels(text, names) {
  let out = text;
  for (const n of names) {
    if (!n) continue;
    out = out.split(`~~[${n}]~~`).join("").split(`[${n}]`).join("");
  }
  return out.replace(/\s{2,}/g, " ").trim() || text.trim();
}

// ---- drops ---------------------------------------------------------------------------------------

/**
 * What a drop of `card` into column `toId` needs. Returns { steps } (possibly empty: only the order
 * changes) or { error }. Steps run one after the other because every write gives the line a new
 * fingerprint: unresolve / replaceLabel / resolve / toggle / keys.
 */
export function planMove(board, card, fromId, toId) {
  if (toId === OTHER) return { error: "toOther" };
  if (board.mode === "checkbox") {
    return { steps: card.checked === (toId === "done") ? [] : [{ kind: "toggle" }] };
  }
  if (board.mode === "key") {
    const to = board.columns.find((c) => c.id === toId) ?? (toId === NONE ? { value: null } : null);
    if (!to) return { error: "toOther" };
    return { steps: fromId === toId ? [] : [{ kind: "keys", key: board.noteKey, value: to.value ?? null }] };
  }
  const to = board.columns.find((c) => c.id === toId);
  if (!to) return { error: "toOther" };
  const steps = [];
  const from = card.label;
  if (from === to.label) {
    if (to.resolves && !card.resolved) steps.push({ kind: "resolve", label: to.label });
    else if (!to.resolves && card.resolved) steps.push({ kind: "unresolve", label: to.label });
  } else {
    if (card.resolved) steps.push({ kind: "unresolve", label: from });
    steps.push({ kind: "replaceLabel", from, to: to.label });
    if (to.resolves) steps.push({ kind: "resolve", label: to.label });
  }
  return { steps };
}

/** The item operation for a step, given the item's current fingerprint. */
export function stepOp(step, fp) {
  switch (step.kind) {
    case "toggle": return { op: "toggle", fp };
    case "resolve": return { op: "resolve", fp, label: step.label };
    case "unresolve": return { op: "unresolve", fp, label: step.label };
    case "replaceLabel": return { op: "replaceLabel", fp, from: step.from, to: step.to };
    default: return { op: "setNoteKeys", keys: { [step.key]: keyWriteValue(step.key, step.value) } };
  }
}

/** True once an item shows the result of a step (used to wait for the change stream). */
export function stepDone(step, item, card) {
  switch (step.kind) {
    case "toggle": return (item.checked === true) !== card.checked;
    case "resolve": return item.labels.some((l) => l.name === step.label && l.resolved);
    case "unresolve": return item.labels.some((l) => l.name === step.label && !l.resolved);
    case "replaceLabel": return item.labels.some((l) => l.name === step.to);
    default: return true;
  }
}

/** The new order of a column after inserting `key` at `index` (removing an earlier entry). */
export function insertAt(order, key, index, alias) {
  const next = order.filter((k) => k !== key && k !== alias);
  next.splice(Math.max(0, Math.min(index, next.length)), 0, key);
  return next;
}
