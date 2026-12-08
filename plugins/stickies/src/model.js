// Pure sticky-wall logic: colours, filters and ordering.
export const COLORS = ["yellow", "orange", "red", "pink", "purple", "blue", "teal", "green", "gray"];
export const SHAPES = ["square", "rounded", "circle"];

const LIGHT = {
  yellow: "#fff3a8", orange: "#ffd9a8", red: "#ffb8b0", pink: "#ffc8e0", purple: "#dcc8ff",
  blue: "#bfdcff", teal: "#b0ece4", green: "#c4eeb4", gray: "#dcdcdc",
};
const DARK = {
  yellow: "#6b5d00", orange: "#7a4a10", red: "#7a2a24", pink: "#7a2f55", purple: "#503a80",
  blue: "#264f80", teal: "#1d6a62", green: "#2f6a24", gray: "#4a4a4a",
};

export function stickyColors(color, scheme) {
  const name = COLORS.includes(color) ? color : "yellow";
  return scheme === "dark" ? { bg: DARK[name], fg: "#f5f5f5" } : { bg: LIGHT[name], fg: "#1d1d1f" };
}
export function shapeOf(shape) {
  return SHAPES.includes(shape) ? shape : "square";
}

export const DEFAULT_PREFS = { filter: { kind: "pinned" }, order: [] };

export function normalizePrefs(raw) {
  const out = { filter: { kind: "pinned" }, order: [] };
  if (!raw || typeof raw !== "object") return out;
  const f = raw.filter;
  if (f && typeof f === "object") {
    if (f.kind === "all") out.filter = { kind: "all" };
    else if ((f.kind === "group" || f.kind === "topic") && typeof f.value === "string") out.filter = { kind: f.kind, value: f.value };
  }
  if (Array.isArray(raw.order)) out.order = raw.order.filter((x) => typeof x === "string").slice(0, 5000);
  return out;
}

export function filterKey(f) {
  return f.kind === "group" || f.kind === "topic" ? `${f.kind}:${f.value}` : f.kind;
}
export function parseFilterKey(key) {
  if (key === "all") return { kind: "all" };
  const m = /^(group|topic):(.*)$/s.exec(key);
  return m ? { kind: m[1], value: m[2] } : { kind: "pinned" };
}

/** Choices for the filter picker: pinned, all, then each group and each topic in use. */
export function filterChoices(notes) {
  const groups = new Set();
  const topics = new Set();
  for (const n of notes) {
    if (n.archived) continue;
    if (n.group) groups.add(n.group);
    for (const t of n.topics) topics.add(t);
  }
  const sort = (s) => [...s].sort((a, b) => a.localeCompare(b));
  return [
    { kind: "pinned" },
    { kind: "all" },
    ...sort(groups).map((value) => ({ kind: "group", value })),
    ...sort(topics).map((value) => ({ kind: "topic", value })),
  ];
}

export function matchesFilter(n, f) {
  if (n.archived) return false;
  if (f.kind === "pinned") return n.pinned;
  if (f.kind === "group") return n.group === f.value || n.group.startsWith(f.value + "/");
  if (f.kind === "topic") return n.topics.includes(f.value);
  return true;
}

/** Notes of the wall in display order: stored order first, the rest by title. */
export function wallNotes(notes, prefs) {
  const rank = new Map(prefs.order.map((id, i) => [id, i]));
  return notes
    .filter((n) => matchesFilter(n, prefs.filter))
    .sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
    });
}

/** New stored order after moving `id` one place (dir -1 or +1) within the visible sequence. */
export function moveInOrder(order, visibleIds, id, dir) {
  const i = visibleIds.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= visibleIds.length) return order;
  const seq = visibleIds.slice();
  [seq[i], seq[j]] = [seq[j], seq[i]];
  const seen = new Set(seq);
  return [...seq, ...order.filter((x) => !seen.has(x))];
}
