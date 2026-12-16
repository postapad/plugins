// What an Inbox entry offers, derived from the item's options (see optionsFor in hints.js). Pure: the view only draws it.
// Dropdown: the group for a new note, nothing else. Everything else is a plain button.

export const MAX_CANDIDATES = 3;
export const MAX_RESULTS = 8;

/**
 * Returns { primary, groupDefault, createGroup, candidates, searchable, discard } where primary is one of
 * "new" | "append:<noteId>" | "search" | "discard", the button drawn with the primary style.
 * candidates: note options in hint order, at most MAX_CANDIDATES. createGroup: { group } when "create the group" is offered.
 */
export function entryModel(item) {
  const opts = item.options ?? [];
  const appends = opts.filter((o) => o.type === "append");
  const create = opts.find((o) => o.type === "createGroup");
  const newOpt = opts.find((o) => o.type === "new" || o.type === "newIn" || o.type === "createGroup");
  const first = opts.find((o) => o.key === item.selected) ?? opts[0];
  let primary = "new";
  if (first?.type === "append") primary = `append:${first.note}`;
  else if (first?.type === "pickNote") primary = "search";
  else if (first?.type === "discard") primary = "discard";
  const hinted = opts.find((o) => (o.type === "new" || o.type === "createGroup") && o.group);
  return {
    primary,
    groupDefault: hinted ? { group: hinted.group, create: hinted.type === "createGroup" } : { group: "", create: false },
    createGroup: create ? { group: create.group } : null,
    hasNew: Boolean(newOpt),
    candidates: appends.slice(0, MAX_CANDIDATES),
    searchable: appends.length === 0,
  };
}

/** Notes whose title contains the query (case-insensitive), the first MAX_RESULTS. */
export function searchNotes(notes, query) {
  const q = String(query ?? "").normalize("NFC").toLowerCase().trim();
  return notes.filter((n) => !q || String(n.title).normalize("NFC").toLowerCase().includes(q)).slice(0, MAX_RESULTS);
}
