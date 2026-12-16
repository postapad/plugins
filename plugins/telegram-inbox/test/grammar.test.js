import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { canonicalLine, parseCommand } from "../src/grammar.js";

const here = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(join(here, "fixtures", "commands.json"), "utf8"));

describe("shared command vectors", () => {
  for (const c of corpus.cases) {
    it(c.id, () => {
      const opts = { botUsername: corpus.botUsername };
      if ("replyCode" in c.input) opts.replyCode = c.input.replyCode;
      const got = parseCommand(c.input.text, opts);
      expect(got).toEqual(c.expect);
      if (c.canonical !== undefined) {
        expect(canonicalLine(got)).toBe(c.canonical);
        // The canonical line followed by a body gives the same target.
        const again = parseCommand(`${c.canonical}\nbody`, opts);
        expect(again.kind).toBe(got.kind);
        if (got.kind === "add") expect(again.target).toEqual(got.target);
        if (got.kind === "new") expect([again.group, again.title]).toEqual([got.group, got.title]);
      }
    });
  }
});

describe("grammar edges", () => {
  it("ignores another bot's name and unknown commands", () => {
    expect(parseCommand("/add@OtherBot x\ny", { botUsername: "PostapadTestBot" }).kind).toBe("plain");
    expect(parseCommand("/usr/bin", { botUsername: "b" }).kind).toBe("plain");
    expect(parseCommand("/add@postapadtestbot Shop\ny", { botUsername: "PostapadTestBot" }).kind).toBe("add");
  });
});
