import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { openEnvelope, ulidFromBytes } from "../src/envelope.js";

const here = dirname(fileURLToPath(import.meta.url));
const corpus = JSON.parse(readFileSync(join(here, "fixtures", "envelopes.json"), "utf8"));
const hex = (h) => Uint8Array.from(h.match(/../g) ?? [], (b) => parseInt(b, 16));

function envelopeOf(id) {
  const syn = corpus.synthetic.find((c) => c.id === id);
  if (syn) return new Uint8Array(syn.size);
  const hit = [...corpus.sealed, ...corpus.sealedBadContent, ...corpus.edited].find((c) => c.id === id);
  return hex(hit.envelopeHex);
}

describe("shared envelope vectors", () => {
  for (const c of corpus.open) {
    it(c.id, async () => {
      const r = await openEnvelope(envelopeOf(c.envelope), corpus.devices[c.device].identity);
      if (c.expect.status === "ok") {
        expect(r.ok).toBe(true);
        expect(r.id).toBe(c.expect.messageId);
        expect(r.message).toEqual(JSON.parse(c.expect.plain));
      } else {
        expect(r).toEqual({ ok: false, code: c.expect.code });
      }
    });
  }
});

it("reads a ULID from 16 bytes", () => {
  const id = corpus.sealed[0].messageId;
  const bytes = hex(corpus.sealed[0].envelopeHex).subarray(6, 22);
  expect(ulidFromBytes(bytes)).toBe(id);
});
