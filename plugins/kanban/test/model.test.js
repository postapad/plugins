import { CHECKBOX_COLUMNS, buildColumns, insertAt, parseQuery, planMove, readKeyValue, stepOp, stripLabels } from "../src/model.js";
import { board } from "./helpers.js";

const note = (over = {}) => ({
  id: "N1", title: "Plan", group: "Work/Q1", topics: ["dev"], labels: [], start: null, due: null, color: null,
  shape: null, pinned: false, archived: false, rev: "r1", ...over,
});
const item = (over = {}) => ({
  fp: "fp1", noteId: "N1", line: 0, kind: "label", text: "ship [todo]", labels: [{ name: "todo", resolved: false }],
  start: null, due: null, ...over,
});
const ctxOf = (notes, items, extra = {}) => ({
  notes: new Map(notes.map((n) => [n.id, n])),
  itemsByNote: new Map(Object.entries(Object.groupBy(items, (i) => i.noteId))),
  mirror: {}, order: {}, collapsed: [], overrides: new Map(), ...extra,
});

describe("parseQuery", () => {
  it("matches words, operators and negation", () => {
    const n = note();
    const i = item();
    expect(parseQuery("")(n, i)).toBe(true);
    expect(parseQuery("ship")(n, i)).toBe(true);
    expect(parseQuery("plan")(n, i)).toBe(true);
    expect(parseQuery("label:todo topic:dev group:work")(n, i)).toBe(true);
    expect(parseQuery("label:done")(n, i)).toBe(false);
    expect(parseQuery("-ship")(n, i)).toBe(false);
    expect(parseQuery('"ship ["')(n, i)).toBe(true);
  });
  it("hides archived notes unless asked", () => {
    const n = note({ archived: true });
    expect(parseQuery("")(n, item())).toBe(false);
    expect(parseQuery("is:archived")(n, item())).toBe(true);
  });
});

describe("buildColumns", () => {
  it("groups label lines by column, resolved labels into the resolves column, the rest into Other", () => {
    const items = [
      item({ fp: "a", line: 0 }),
      item({ fp: "b", line: 1, text: "x [doing]", labels: [{ name: "doing", resolved: false }] }),
      item({ fp: "c", line: 2, text: "y [done]", labels: [{ name: "done", resolved: true }] }),
      item({ fp: "d", line: 3, text: "z [idea]", labels: [{ name: "idea", resolved: false }] }),
      item({ fp: "e", line: 4, kind: "checkbox", text: "no label", labels: [] }),
    ];
    const cols = buildColumns(board(), ctxOf([note()], items));
    const text = (id) => cols.find((c) => c.id === id)?.cards.map((c) => c.text);
    expect(text("c-todo")).toEqual(["ship"]);
    expect(text("c-doing")).toEqual(["x"]);
    expect(text("c-done")).toEqual(["y"]);
    expect(text("other")).toEqual(["z [idea]"]);
    expect(cols.find((c) => c.id === "c-done").cards[0].resolved).toBe(true);
  });

  it("puts unknown fingerprints last and honours a stored order and aliases", () => {
    const items = [item({ fp: "a", line: 0, text: "one [todo]" }), item({ fp: "b", line: 1, text: "two [todo]" }), item({ fp: "c", line: 2, text: "three [todo]" })];
    const order = { "c-todo": ["c", "@N1:1"] };
    const cols = buildColumns(board(), ctxOf([note()], items, { order }));
    expect(cols[0].cards.map((c) => c.text)).toEqual(["three", "two", "one"]);
  });

  it("applies optimistic overrides", () => {
    const cols = buildColumns(board(), ctxOf([note()], [item()], { overrides: new Map([["fp1", "c-doing"]]) }));
    expect(cols[0].cards).toHaveLength(0);
    expect(cols[1].cards.map((c) => c.key)).toEqual(["fp1"]);
  });

  it("checkbox mode splits open and done", () => {
    const items = [
      item({ fp: "a", kind: "checkbox", text: "milk", checked: false, labels: [] }),
      item({ fp: "b", line: 1, kind: "checkbox", text: "eggs", checked: true, labels: [] }),
      item({ fp: "c", line: 2, text: "label only" }),
    ];
    const cols = buildColumns(board({ mode: "checkbox" }), ctxOf([note()], items));
    expect(cols.map((c) => [c.id, c.cards.map((x) => x.text)])).toEqual([["open", ["milk"]], ["done", ["eggs"]]]);
    expect(CHECKBOX_COLUMNS).toHaveLength(2);
  });

  it("note key mode reads built-in keys and the mirror", () => {
    const notes = [note({ id: "N1", color: "red" }), note({ id: "N2", title: "B" }), note({ id: "N3", title: "C", color: "teal" })];
    const b = board({ mode: "key", noteKey: "color", columns: [{ id: "k1", title: "Red", value: "red" }] });
    const cols = buildColumns(b, ctxOf(notes, []));
    expect(cols.find((c) => c.id === "k1").cards.map((c) => c.key)).toEqual(["N1"]);
    expect(cols.find((c) => c.id === "none").cards.map((c) => c.key)).toEqual(["N2"]);
    expect(cols.find((c) => c.id === "other").cards.map((c) => c.key)).toEqual(["N3"]);
    expect(readKeyValue(note(), "status", { N1: "open" })).toBe("open");
  });
});

describe("planMove / stepOp", () => {
  const card = (over = {}) => ({ key: "fp1", fp: "fp1", label: "todo", resolved: false, checked: false, ...over });
  it("replaces the label", () => {
    expect(planMove(board(), card(), "c-todo", "c-doing")).toEqual({ steps: [{ kind: "replaceLabel", from: "todo", to: "doing" }] });
  });
  it("replaces then resolves into a resolves column, and unresolves on the way out", () => {
    expect(planMove(board(), card(), "c-todo", "c-done").steps.map((s) => s.kind)).toEqual(["replaceLabel", "resolve"]);
    expect(planMove(board(), card({ label: "done", resolved: true }), "c-done", "c-todo").steps.map((s) => s.kind)).toEqual(["unresolve", "replaceLabel"]);
  });
  it("resolves in place when the label stays", () => {
    const b = board({ columns: [{ id: "x", label: "task" }, { id: "y", label: "task", resolves: true }] });
    expect(planMove(b, card({ label: "task" }), "x", "y").steps).toEqual([{ kind: "resolve", label: "task" }]);
  });
  it("refuses a drop on Other, toggles checkboxes, writes note keys", () => {
    expect(planMove(board(), card(), "c-todo", "other")).toEqual({ error: "toOther" });
    expect(planMove(board({ mode: "checkbox" }), card(), "open", "done").steps).toEqual([{ kind: "toggle" }]);
    expect(planMove(board({ mode: "checkbox" }), card({ checked: true }), "done", "done").steps).toEqual([]);
    const b = board({ mode: "key", noteKey: "pinned", columns: [{ id: "p", value: "true" }] });
    const steps = planMove(b, card(), "none", "p").steps;
    expect(stepOp(steps[0], null)).toEqual({ op: "setNoteKeys", keys: { pinned: true } });
  });
});

describe("helpers", () => {
  it("strips chosen label brackets", () => {
    expect(stripLabels("ship it [todo]", ["todo"])).toBe("ship it");
    expect(stripLabels("[todo]", ["todo"])).toBe("[todo]");
  });
  it("inserts at an index and drops the old entry", () => {
    expect(insertAt(["a", "b", "c"], "c", 0, "@x")).toEqual(["c", "a", "b"]);
    expect(insertAt(["a", "b"], "z", 9, "@z")).toEqual(["a", "b", "z"]);
  });
});

describe("readKeyValue with the host keys map", () => {
  it("prefers summary.keys and falls back to the mirror", () => {
    const note = { id: "n1", topics: [], keys: { status: "doing" } };
    expect(readKeyValue(note, "status", { n1: "todo" })).toBe("doing");
    expect(readKeyValue({ id: "n1", topics: [] }, "status", { n1: "todo" })).toBe("todo");
    expect(readKeyValue({ id: "n2", topics: [], keys: {} }, "status", {})).toBe(null);
  });
});
