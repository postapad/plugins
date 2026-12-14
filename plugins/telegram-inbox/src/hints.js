// Hint resolution: where does a message go? Pure functions over the note summaries of notes.read.
// Result: { action: "append", note } | { action: "create", group, title } | { action: "ask", reason, candidates?, groups? }.

import { ULID_RE } from "./envelope.js";

const nfc = (s) => String(s).normalize("NFC");
const similar = (s) => nfc(s).toLowerCase();
const isId = (s) => ULID_RE.test(String(s).toUpperCase());
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const cp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ask = (reason, extra) => ({ action: "ask", reason, ...extra });

/** Every group of a note, its ancestors and the extra groups (empty folders), NFC-normalized, root excluded. */
export function knownGroups(notes, extra = []) {
  const set = new Set();
  const add = (g) => {
    if (g === null || g === undefined || g === "") return;
    const parts = nfc(g).split("/");
    for (let i = 1; i <= parts.length; i++) set.add(parts.slice(0, i).join("/"));
  };
  for (const n of notes) add(n.group);
  for (const g of extra) add(g);
  return [...set].sort(cp);
}

function resolveNote(target, notes) {
  const wanted = target.note;
  if (isId(wanted)) {
    const hit = notes.find((n) => n.id.toUpperCase() === String(wanted).toUpperCase());
    if (hit) return hit.archived ? ask("archived", { candidates: [hit.id] }) : { action: "append", note: hit.id };
  }
  const group = target.group;
  const inScope = (n) => group === null || group === undefined ? true : group === "" ? !n.group : nfc(n.group ?? "") === nfc(group);
  const title = nfc(wanted);
  const exact = notes.filter((n) => inScope(n) && nfc(n.title) === title);
  const live = exact.filter((n) => !n.archived).sort(byId);
  if (live.length === 1) return { action: "append", note: live[0].id };
  if (live.length > 1) return ask("ambiguous", { candidates: live.map((n) => n.id) });
  const old = exact.filter((n) => n.archived).sort(byId);
  if (old.length) return ask("archived", { candidates: old.map((n) => n.id) });
  const low = similar(wanted);
  const alike = notes.filter((n) => !n.archived && similar(n.title) === low).sort(byId);
  if (alike.length) return ask("similar", { candidates: alike.map((n) => n.id) });
  return ask("missing", { candidates: [] });
}

function noteById(id, notes) {
  return id ? notes.find((n) => n.id.toUpperCase() === String(id).toUpperCase()) : undefined;
}

function viaRef(ref, placed, notes) {
  const direct = noteById(ref?.note, notes);
  const mapped = noteById(ref ? placed[ref.message] : null, notes);
  const hit = direct ?? mapped;
  if (!hit) return null;
  return hit.archived ? ask("archived", { candidates: [hit.id] }) : { action: "append", note: hit.id };
}

/**
 * input: { command, choice?, placed?, notes: [{ id, title, group, archived }], groups? }
 * `placed` maps message id to note id (the device's placement map).
 */
export function resolveHint({ command, choice = null, placed = {}, notes, groups = [] }) {
  if (choice) {
    if (choice.kind === "inbox") return ask("none");
    if (choice.kind === "new") return { action: "create", group: null, title: null };
    if (choice.kind === "note") {
      const n = noteById(choice.id, notes);
      if (!n) return ask("missing", { candidates: [] });
      return n.archived ? ask("archived", { candidates: [n.id] }) : { action: "append", note: n.id };
    }
    if (choice.kind === "same-as") {
      return viaRef({ message: choice.message, note: choice.note }, placed, notes) ?? ask("reply-unknown", { candidates: [] });
    }
  }
  switch (command?.kind) {
    case "add": return resolveNote(command.target, notes);
    case "reply": {
      const r = viaRef(command.ref, placed, notes);
      if (r) return r;
      if (command.target) return resolveNote(command.target, notes);
      return ask("reply-unknown", { candidates: [] });
    }
    case "new": {
      const group = command.group === "" ? null : command.group ?? null;
      const title = command.title ?? null;
      if (group === null) return { action: "create", group: null, title };
      const known = knownGroups(notes, groups);
      const g = nfc(group);
      if (known.includes(g)) return { action: "create", group: g, title };
      const low = similar(g);
      const alike = known.filter((k) => similar(k) === low);
      if (alike.length) return ask("similar-group", { groups: alike });
      return ask("missing-group", { groups: [g] });
    }
    default: return ask("none");
  }
}

/** The text a message adds to a note or the body of a new note. */
export function bodyOf(message) {
  const b = message?.command?.body;
  return typeof b === "string" ? b : message?.text ?? "";
}

/** A note title taken from a hint; a note id is not a title. */
function titleHint(command) {
  if (command?.kind === "new") return command.title ?? null;
  const n = command?.target?.note;
  return typeof n === "string" && n && !isId(n) ? n : null;
}

/**
 * The choices the Inbox view offers for a resolution, preselected first (contract section 7).
 * Option types: append (note), new (group, title), newIn (pick a group), pickNote (pick a note),
 * createGroup (group, title; the app asks the user to confirm), discard.
 */
export function optionsFor(resolution, command, notes, groups = []) {
  const title = titleHint(command);
  const known = knownGroups(notes, groups);
  const opt = (type, rest = {}) => ({ key: type + (rest.note ? `:${rest.note}` : "") + (rest.group != null ? `:${rest.group}` : ""), type, ...rest });
  const discard = opt("discard");
  const newRoot = opt("new", { group: null, title });
  const newIn = opt("newIn", { title });
  const pickNote = opt("pickNote");
  if (resolution.action === "append") return [opt("append", { note: resolution.note }), newRoot, pickNote, discard];
  if (resolution.action === "create") return [opt("new", { group: resolution.group, title: resolution.title }), pickNote, discard];
  switch (resolution.reason) {
    case "ambiguous": case "similar": case "archived": {
      const cands = resolution.candidates.map((id) => opt("append", { note: id }));
      return [...cands, opt("new", { group: null, title: title ?? null, named: true }), pickNote, discard];
    }
    case "missing": {
      const g = command?.target?.group;
      const group = g && known.includes(nfc(g)) ? nfc(g) : null;
      return [opt("new", { group, title, named: true }), pickNote, discard];
    }
    case "missing-group": {
      const g = resolution.groups[0];
      return [opt("createGroup", { group: g, title }), opt("new", { group: null, title }), newIn, discard];
    }
    case "similar-group": {
      const alike = resolution.groups.map((g) => opt("new", { group: g, title }));
      return [...alike, opt("createGroup", { group: nfc(command.group), title }), opt("new", { group: null, title }), discard];
    }
    case "reply-unknown": return [pickNote, opt("new", { group: null, title }), discard];
    default: return [newRoot, newIn, pickNote, discard];
  }
}
