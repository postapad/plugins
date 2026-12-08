import { createHash } from "node:crypto";
import {
  OP, OTS_MAGIC, PENDING_TAG, bitcoinHeights, buildOts, bytesToHex, concat, hexToBytes, normalizeCalendar, parseOts,
  parseTimestamp, pendingAttestation, pendingLeaves, pendingUri, sanitizeCalendars, serializeTimestamp, sha256, stampDigest,
  stampRequest, upgradeProof, upgradeRequest, writeVarbytes, writeVaruint,
} from "../src/ots.js";
import { Service } from "../src/service.js";

const CAL_A = "https://alice.btc.calendar.opentimestamps.org";
const CAL_B = "https://bob.btc.calendar.opentimestamps.org";
const NET = [CAL_A, CAL_B, "https://finney.calendar.eternitywall.com"];
const HEAD = { seq: 7, hash: "ab".repeat(32) };
const nodeSha = (b) => new Uint8Array(createHash("sha256").update(b).digest());
const bytes = (...n) => Uint8Array.from(n);

/** What a calendar answers to POST /digest: append a nonce, hash, then a pending attestation naming itself. */
function calendarReply(cal, nonce) {
  return serializeTimestamp({
    items: [{ op: OP.append, arg: nonce, next: { items: [{ op: OP.sha256, arg: null, next: { items: [pendingAttestation(cal)] } }] } }],
  });
}
const commitment = (digest, nonce) => nodeSha(concat(digest, nonce));

describe("sha256", () => {
  it("matches the platform implementation", () => {
    for (const len of [0, 1, 3, 55, 56, 63, 64, 65, 200]) {
      const data = Uint8Array.from({ length: len }, (_, i) => (i * 7 + 3) & 255);
      expect(bytesToHex(sha256(data))).toBe(bytesToHex(nodeSha(data)));
    }
  });
});

describe("serialization", () => {
  it("writes varuints the way the proof format does", () => {
    expect([...writeVaruint(0)]).toEqual([0]);
    expect([...writeVaruint(127)]).toEqual([127]);
    expect([...writeVaruint(128)]).toEqual([0x80, 0x01]);
    expect([...writeVaruint(300)]).toEqual([0xac, 0x02]);
    expect([...writeVarbytes(bytes(9, 9))]).toEqual([2, 9, 9]);
  });

  it("round-trips a timestamp with forks, operations and attestations byte for byte", () => {
    const ts = {
      items: [
        { op: OP.append, arg: bytes(1, 2, 3), next: { items: [{ op: OP.sha256, arg: null, next: { items: [pendingAttestation(CAL_A)] } }] } },
        { op: OP.prepend, arg: bytes(4), next: { items: [pendingAttestation(CAL_B)] } },
        { att: { tag: bytes(5, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01), payload: writeVaruint(358391) } },
      ],
    };
    const raw = serializeTimestamp(ts);
    expect(raw[0]).toBe(0xff); // a fork marker before every item but the last
    expect(bytesToHex(serializeTimestamp(parseTimestamp(raw)))).toBe(bytesToHex(raw));
  });

  it("rejects truncated, trailing and unknown data", () => {
    const raw = calendarReply(CAL_A, bytes(1, 2, 3, 4));
    expect(() => parseTimestamp(raw.subarray(0, raw.length - 2))).toThrow();
    expect(() => parseTimestamp(concat(raw, bytes(0)))).toThrow();
    expect(() => parseTimestamp(bytes(0x42))).toThrow();
    expect(() => parseTimestamp(new Uint8Array(0))).toThrow();
  });

  it("builds an .ots file with the documented header and parses it back", () => {
    const digest = hexToBytes(HEAD.hash);
    const ts = parseTimestamp(calendarReply(CAL_A, bytes(1, 2, 3, 4)));
    const file = buildOts(digest, ts);
    expect(bytesToHex(file.subarray(0, OTS_MAGIC.length))).toBe("004f70656e54696d657374616d7073000050726f6f6600bf89e2e884e89294");
    expect(file[OTS_MAGIC.length]).toBe(1); // version
    expect(file[OTS_MAGIC.length + 1]).toBe(0x08); // SHA-256 file hash
    expect(bytesToHex(file.subarray(OTS_MAGIC.length + 2, OTS_MAGIC.length + 34))).toBe(HEAD.hash);
    const back = parseOts(file);
    expect(bytesToHex(back.digest)).toBe(HEAD.hash);
    expect(bytesToHex(serializeTimestamp(back.ts))).toBe(bytesToHex(serializeTimestamp(ts)));
    expect(() => parseOts(file.subarray(1))).toThrow();
    expect(() => buildOts(new Uint8Array(31), ts)).toThrow();
  });
});

describe("calendar requests", () => {
  it("posts the raw 32-byte digest to /digest", () => {
    const digest = hexToBytes(HEAD.hash);
    const req = stampRequest(CAL_A, digest);
    expect(req.url).toBe(`${CAL_A}/digest`);
    expect(req.method).toBe("POST");
    expect(req.body).toBe(digest);
    expect(req.body.length).toBe(32);
    expect(req.headers.Accept).toBe("application/vnd.opentimestamps.v1");
  });

  it("asks for the commitment as lower-case hex under /timestamp/", () => {
    const req = upgradeRequest(CAL_B, bytes(0xab, 0x01, 0xff));
    expect(req.url).toBe(`${CAL_B}/timestamp/ab01ff`);
    expect(req.method).toBe("GET");
  });

  it("accepts only https origins from the allowlist", () => {
    expect(normalizeCalendar(`${CAL_A}/`)).toBe(CAL_A);
    expect(normalizeCalendar("http://alice.btc.calendar.opentimestamps.org")).toBeNull();
    expect(normalizeCalendar(`${CAL_A}/digest`)).toBeNull();
    expect(normalizeCalendar("not a url")).toBeNull();
    expect(sanitizeCalendars([`${CAL_B}/`, CAL_B, "https://evil.example", CAL_A], NET)).toEqual([CAL_B, CAL_A]);
  });
});

describe("stampDigest", () => {
  const digest = hexToBytes(HEAD.hash);

  it("merges every answering calendar into one proof and tolerates a failing one", async () => {
    const sent = [];
    const send = async (req) => {
      sent.push(req);
      if (req.url.startsWith(CAL_B)) return { status: 500, body: new Uint8Array(0) };
      return { status: 200, body: calendarReply(CAL_A, bytes(9, 9, 9, 9)) };
    };
    const r = await stampDigest(digest, [CAL_A, CAL_B], send);
    expect(sent.map((s) => s.url)).toEqual([`${CAL_A}/digest`, `${CAL_B}/digest`]);
    expect(r.calendars).toEqual([CAL_A]);
    expect(r.failed).toHaveLength(1);
    const { ts } = parseOts(r.ots);
    const leaves = pendingLeaves(ts, digest);
    expect(leaves).toHaveLength(1);
    expect(leaves[0].uri).toBe(CAL_A);
    expect(bytesToHex(leaves[0].msg)).toBe(bytesToHex(commitment(digest, bytes(9, 9, 9, 9))));
  });

  it("throws when no calendar answers", async () => {
    await expect(stampDigest(digest, [CAL_A], async () => ({ status: 503, body: new Uint8Array(0) }))).rejects.toThrow(/no calendar/);
    await expect(stampDigest(digest, [CAL_A], async () => { throw new Error("offline"); })).rejects.toThrow(/no calendar/);
  });
});

describe("upgradeProof", () => {
  const digest = hexToBytes(HEAD.hash);
  const nonceA = bytes(1, 1, 1, 1);
  const nonceB = bytes(2, 2, 2, 2);
  const proof = () => buildOts(digest, { items: [...parseTimestamp(calendarReply(CAL_A, nonceA)).items, ...parseTimestamp(calendarReply(CAL_B, nonceB)).items] });
  const bitcoin = serializeTimestamp({ items: [{ att: { tag: bytes(0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01), payload: writeVaruint(800000) } }] });

  it("fetches the commitment of each pending leaf and splices in the completed timestamp", async () => {
    const urls = [];
    const send = async (req) => {
      urls.push(req.url);
      return req.url === `${CAL_A}/timestamp/${bytesToHex(commitment(digest, nonceA))}` ? { status: 200, body: bitcoin } : { status: 404, body: new Uint8Array(0) };
    };
    const r = await upgradeProof(proof(), NET, send);
    expect(urls).toHaveLength(2);
    expect(r.upgraded).toBe(1);
    expect(r.pending).toBe(1);
    expect(r.heights).toEqual([800000]);
    expect(r.failed).toEqual([]);
    const { ts } = parseOts(r.ots);
    expect(bitcoinHeights(ts)).toEqual([800000]);
    expect(pendingLeaves(ts, digest).map((l) => l.uri)).toEqual([CAL_B]);
  });

  it("leaves the proof byte-identical while everything is still pending", async () => {
    const original = proof();
    const r = await upgradeProof(original, NET, async () => ({ status: 404, body: new Uint8Array(0) }));
    expect(r.upgraded).toBe(0);
    expect(bytesToHex(r.ots)).toBe(bytesToHex(original));
  });

  it("does not contact a calendar that is not allowed", async () => {
    const urls = [];
    await upgradeProof(proof(), [CAL_A], async (req) => { urls.push(req.url); return { status: 404, body: new Uint8Array(0) }; });
    expect(urls).toHaveLength(1);
    expect(urls[0].startsWith(CAL_A)).toBe(true);
  });

  it("reads the calendar address of a pending attestation", () => {
    expect(pendingUri(pendingAttestation(CAL_A).att)).toBe(CAL_A);
    expect(pendingUri({ tag: bytes(0, 0, 0, 0, 0, 0, 0, 0), payload: new Uint8Array(0) })).toBeNull();
    expect(bytesToHex(PENDING_TAG)).toBe("83dfe30d2ef90c8e");
  });
});

describe("Service", () => {
  function fakeClient({ head = HEAD, replies = {} } = {}) {
    const store = new Map();
    const calls = [];
    return {
      calls, store,
      async call(method, params) {
        calls.push([method, params]);
        switch (method) {
          case "storage.get": return { value: store.has(params.key) ? store.get(params.key) : null };
          case "storage.set": store.set(params.key, structuredClone(params.value)); return {};
          case "ledger.head": return { head };
          case "ledger.anchor": return { recorded: true };
          case "net.fetch": return replies[params.url] ?? { status: 404, headers: {}, body: new Uint8Array(0) };
          default: throw new Error(method);
        }
      },
    };
  }
  const reply = (cal, nonce) => ({ status: 200, headers: {}, body: calendarReply(cal, nonce) });

  it("contacts nothing until stamp is called", async () => {
    const c = fakeClient();
    const s = new Service(c, NET);
    await s.settings();
    await s.records();
    await s.head();
    expect(c.calls.some(([m]) => m === "net.fetch")).toBe(false);
  });

  it("stamps the head, stores the record and exports the .ots", async () => {
    const c = fakeClient({ replies: { [`${CAL_A}/digest`]: reply(CAL_A, bytes(1, 2, 3, 4)) } });
    const s = new Service(c, NET, () => 1234);
    const r = await s.stamp();
    expect(r.existing).toBe(false);
    expect(r.record).toMatchObject({ seq: 7, hash: HEAD.hash, calendars: [CAL_A], time: 1234, status: "pending" });
    expect(c.calls.filter(([m]) => m === "ledger.anchor")).toHaveLength(1);
    expect((await s.records())).toHaveLength(1);
    const again = await s.stamp();
    expect(again.existing).toBe(true);
    expect(c.calls.filter(([m, p]) => m === "net.fetch" && p.method === "POST")).toHaveLength(3); // only the first stamp posted, once per default calendar
    const files = await s.exportFiles();
    expect(files).toHaveLength(1);
    expect(files[0].name).toBe("postapad-ledger-7-abababab.ots");
    expect(bytesToHex(parseOts(files[0].bytes).digest)).toBe(HEAD.hash);
  });

  it("refuses to stamp when the ledger is off", async () => {
    const s = new Service(fakeClient({ head: null }), NET);
    await expect(s.stamp()).rejects.toMatchObject({ code: "ledger-off" });
  });

  it("keeps only allowed calendars in the settings", async () => {
    const s = new Service(fakeClient(), NET);
    expect((await s.settings()).calendars).toEqual(NET);
    const r = await s.saveCalendars([CAL_B, "https://evil.example"]);
    expect(r.kept).toEqual([CAL_B]);
    expect(r.rejected).toEqual(["https://evil.example"]);
    expect((await s.settings()).calendars).toEqual([CAL_B]);
    await expect(s.saveCalendars(["https://evil.example"])).rejects.toThrow();
  });

  it("upgrades a stored record and marks it complete", async () => {
    const digest = hexToBytes(HEAD.hash);
    const nonce = bytes(1, 2, 3, 4);
    const done = serializeTimestamp({ items: [{ att: { tag: bytes(0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01), payload: writeVaruint(900000) } }] });
    const c = fakeClient({ replies: { [`${CAL_A}/digest`]: reply(CAL_A, nonce) } });
    const s = new Service(c, [CAL_A]);
    await s.stamp();
    c.calls.length = 0;
    c.store.set("settings", { calendars: [CAL_A] });
    const key = `${CAL_A}/timestamp/${bytesToHex(commitment(digest, nonce))}`;
    const fresh = new Service({ ...c, call: (m, p) => (m === "net.fetch" && p.url === key ? Promise.resolve({ status: 200, headers: {}, body: done }) : c.call(m, p)) }, [CAL_A]);
    const r = await fresh.upgrade();
    expect(r).toMatchObject({ checked: 1, upgraded: 1 });
    const [rec] = await fresh.records();
    expect(rec).toMatchObject({ status: "complete", heights: [900000] });
    expect((await fresh.upgrade()).checked).toBe(0);
  });
});
