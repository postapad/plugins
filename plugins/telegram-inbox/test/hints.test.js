import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { knownGroups, optionsFor, resolveHint } from "../src/hints.js";

const here = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(join(here, "fixtures", "hints.json"), "utf8"));

describe("shared hint vectors", () => {
  for (const c of corpus.cases) {
    it(c.id, () => {
      const got = resolveHint({ ...c.input, notes: corpus.notes, groups: corpus.groups });
      expect(got).toEqual(c.expect);
    });
  }
});

describe("choices", () => {
  const notes = corpus.notes;
  const run = (command) => {
    const r = resolveHint({ command, notes, groups: corpus.groups });
    return optionsFor(r, command, notes, corpus.groups);
  };

  it("offers a new note, a group, a note and discard when there is no target", () => {
    expect(run({ kind: "plain", body: "x" }).map((o) => o.type)).toEqual(["new", "newIn", "pickNote", "discard"]);
  });

  it("preselects the first candidate of an ambiguous target and lists the others", () => {
    const o = run({ kind: "add", target: { group: null, note: "Weekly sync" }, body: "x" });
    expect(o.map((x) => x.type)).toEqual(["append", "append", "new", "pickNote", "discard"]);
    expect(o[0].note).toBe("01KD0000000000000000000002");
    expect(o[2].title).toBe("Weekly sync");
  });

  it("offers to create a group only as an explicit choice, first for a missing group", () => {
    const o = run({ kind: "new", group: "travel", title: "Trip", body: "x" });
    expect(o.map((x) => x.type)).toEqual(["createGroup", "new", "newIn", "discard"]);
    expect(o[0]).toMatchObject({ group: "travel", title: "Trip" });
    expect(o[1].group).toBeNull();
  });

  it("puts the similar group first and never creates a group by itself", () => {
    const o = run({ kind: "new", group: "Work/Meetings", title: "X", body: "x" });
    expect(o[0]).toMatchObject({ type: "new", group: "work/meetings" });
    expect(o.map((x) => x.type)).toEqual(["new", "createGroup", "new", "discard"]);
  });

  it("names a missing note's new note and uses the named group when it exists", () => {
    const o = run({ kind: "add", target: { group: "work", note: "Nothing" }, body: "x" });
    expect(o[0]).toMatchObject({ type: "new", group: "work", title: "Nothing" });
  });

  it("does not use a note id as a title", () => {
    const o = run({ kind: "add", target: { group: null, note: "01KD0000000000000000000099" }, body: "x" });
    expect(o[0].title).toBeNull();
  });

  it("knows ancestors and empty groups", () => {
    expect(knownGroups(notes, corpus.groups)).toContain("work");
    expect(knownGroups(notes, corpus.groups)).toContain("projects/empty");
  });
});
