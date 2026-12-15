import assert from "node:assert/strict";
import { test } from "node:test";
import { checkBundle } from "../scripts/check.mjs";

const manifest = { net: ["https://api.example.com"] };

test("a URL in a whole-line comment is ignored", () => {
  const src = "// see https://docs.other.example/page\n/* https://a.example */\n * https://b.example\n */\nconst x = 1;\n";
  assert.deepEqual(checkBundle("p", src, manifest), []);
});

test("a URL in code is still checked, also after a trailing comment marker", () => {
  const bad = 'const u = "https://evil.example/x"; // ok\n';
  assert.equal(checkBundle("p", bad, manifest).length, 1);
  assert.deepEqual(checkBundle("p", 'const u = "https://api.example.com/x";\n', manifest), []);
});

test("a URL on the same line as code after a block comment start is still checked", () => {
  assert.equal(checkBundle("p", 'x = "https://evil.example"; /* c */\n', manifest).length, 1);
});
