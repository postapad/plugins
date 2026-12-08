// OpenTimestamps helpers: pure functions, no DOM, no network. The calendar wire format is written from the public
// OpenTimestamps documentation and reference client; see the README for what is unverified.

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8", { fatal: true });

// ---- bytes -------------------------------------------------------------------------------------------------

export function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 || /[^0-9a-fA-F]/.test(hex)) throw new Error("not hex");
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function bytesToHex(bytes) {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x2000) s += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
  return btoa(s);
}

export function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---- SHA-256 (synchronous, so proofs can be walked without async plumbing) --------------------------------------

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01,
  0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc,
  0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08,
  0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(data) {
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const padded = new Uint8Array(Math.ceil((data.length + 9) / 64) * 64);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor((data.length * 8) / 0x100000000));
  view.setUint32(padded.length - 4, (data.length * 8) >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
  return out;
}

// ---- serialization primitives ---------------------------------------------------------------------------------------

export function writeVaruint(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("bad varuint");
  const out = [];
  while (n >= 0x80) { out.push((n % 0x80) | 0x80); n = Math.floor(n / 0x80); }
  out.push(n);
  return Uint8Array.from(out);
}

export function writeVarbytes(bytes) {
  return concat(writeVaruint(bytes.length), bytes);
}

class Reader {
  constructor(bytes) { this.b = bytes; this.i = 0; }
  get done() { return this.i >= this.b.length; }
  byte() {
    if (this.i >= this.b.length) throw new Error("unexpected end of data");
    return this.b[this.i++];
  }
  take(n) {
    if (n < 0 || this.i + n > this.b.length) throw new Error("unexpected end of data");
    const out = this.b.subarray(this.i, this.i + n);
    this.i += n;
    return out;
  }
  varuint() {
    let n = 0, mul = 1;
    for (let k = 0; k < 8; k++) {
      const c = this.byte();
      n += (c & 0x7f) * mul;
      if (!(c & 0x80)) return n;
      mul *= 0x80;
    }
    throw new Error("varuint too long");
  }
  varbytes(max) {
    const n = this.varuint();
    if (n > max) throw new Error("field too long");
    return this.take(n);
  }
}

// ---- timestamp tree --------------------------------------------------------------------------------------------------

export const OP = { sha256: 0x08, append: 0xf0, prepend: 0xf1, reverse: 0xf2, hexlify: 0xf3 };
const OP_WITH_ARG = new Set([OP.append, OP.prepend]);
const OP_NO_ARG = new Set([OP.sha256, OP.reverse, OP.hexlify]);
const FORK = 0xff;
const ATTESTATION = 0x00;
export const PENDING_TAG = Uint8Array.from([0x83, 0xdf, 0xe3, 0x0d, 0x2e, 0xf9, 0x0c, 0x8e]);
export const BITCOIN_TAG = Uint8Array.from([0x05, 0x88, 0x96, 0x0d, 0x73, 0xd7, 0x19, 0x01]);
const MAX_DEPTH = 256;
const MAX_ARG = 4096;
const MAX_PAYLOAD = 8192;
const MAX_URI = 1000;
const MAX_ITEMS = 20000;

const tagIs = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * A timestamp is `{ items }`; an item is `{ att: { tag, payload } }` or `{ op, arg, next: Timestamp }`.
 * Item order is kept as read, so parse + serialize returns the same bytes.
 */
function readTimestamp(r, budget, depth) {
  if (depth > MAX_DEPTH) throw new Error("timestamp too deep");
  const items = [];
  for (;;) {
    let tag = r.byte();
    const more = tag === FORK;
    if (more) tag = r.byte();
    if (--budget.n < 0) throw new Error("timestamp too large");
    if (tag === ATTESTATION) {
      const attTag = r.take(8).slice();
      const payload = r.varbytes(MAX_PAYLOAD).slice();
      items.push({ att: { tag: attTag, payload } });
    } else if (OP_WITH_ARG.has(tag)) {
      const arg = r.varbytes(MAX_ARG).slice();
      items.push({ op: tag, arg, next: readTimestamp(r, budget, depth + 1) });
    } else if (OP_NO_ARG.has(tag)) {
      items.push({ op: tag, arg: null, next: readTimestamp(r, budget, depth + 1) });
    } else {
      throw new Error(`unsupported operation 0x${tag.toString(16)}`);
    }
    if (!more) return { items };
  }
}

/** Parses a timestamp (the calendar response body, or the tail of an .ots file). Must consume all bytes. */
export function parseTimestamp(bytes) {
  const r = new Reader(bytes);
  const ts = readTimestamp(r, { n: MAX_ITEMS }, 0);
  if (!r.done) throw new Error("trailing bytes after timestamp");
  return ts;
}

export function serializeTimestamp(ts) {
  if (!ts.items.length) throw new Error("empty timestamp");
  const parts = [];
  ts.items.forEach((item, i) => {
    if (i < ts.items.length - 1) parts.push(Uint8Array.of(FORK));
    if (item.att) parts.push(Uint8Array.of(ATTESTATION), item.att.tag, writeVarbytes(item.att.payload));
    else {
      parts.push(Uint8Array.of(item.op));
      if (item.arg) parts.push(writeVarbytes(item.arg));
      parts.push(serializeTimestamp(item.next));
    }
  });
  return concat(...parts);
}

/** Applies one operation to a message. Only the operations calendars use are supported. */
export function applyOp(op, arg, msg) {
  switch (op) {
    case OP.sha256: return sha256(msg);
    case OP.append: return concat(msg, arg);
    case OP.prepend: return concat(arg, msg);
    case OP.reverse: return msg.slice().reverse();
    case OP.hexlify: return enc.encode(bytesToHex(msg));
    default: throw new Error("unsupported operation");
  }
}

/** The calendar address of a pending attestation, or null when the payload is malformed. */
export function pendingUri(att) {
  if (!tagIs(att.tag, PENDING_TAG)) return null;
  try {
    const r = new Reader(att.payload);
    const uri = dec.decode(r.varbytes(MAX_URI));
    return r.done ? uri : null;
  } catch {
    return null;
  }
}

export function pendingAttestation(uri) {
  return { att: { tag: PENDING_TAG, payload: writeVarbytes(enc.encode(uri)) } };
}

/** Bitcoin block heights named by the attestations of a timestamp (claims only; nothing is verified here). */
export function bitcoinHeights(ts) {
  const out = [];
  for (const item of ts.items) {
    if (item.att && tagIs(item.att.tag, BITCOIN_TAG)) {
      try {
        const r = new Reader(item.att.payload);
        const h = r.varuint();
        if (r.done) out.push(h);
      } catch { /* malformed claim is ignored */ }
    } else if (item.next) out.push(...bitcoinHeights(item.next));
  }
  return out;
}

/** Every pending attestation with the message (commitment) the calendar knows it by. */
export function pendingLeaves(ts, msg) {
  const out = [];
  for (const item of ts.items) {
    if (item.att) {
      const uri = pendingUri(item.att);
      if (uri) out.push({ ts, item, msg, uri });
    } else out.push(...pendingLeaves(item.next, applyOp(item.op, item.arg, msg)));
  }
  return out;
}

/** Replaces a pending attestation by the items of a completed timestamp that starts at the same message. */
export function replacePending(leaf, completed) {
  const at = leaf.ts.items.indexOf(leaf.item);
  if (at < 0) throw new Error("leaf is no longer in the tree");
  leaf.ts.items.splice(at, 1, ...completed.items);
}

// ---- .ots file ---------------------------------------------------------------------------------------------------------

export const OTS_MAGIC = Uint8Array.from([
  0x00, 0x4f, 0x70, 0x65, 0x6e, 0x54, 0x69, 0x6d, 0x65, 0x73, 0x74, 0x61, 0x6d, 0x70, 0x73, 0x00, 0x00, 0x50, 0x72, 0x6f, 0x6f, 0x66,
  0x00, 0xbf, 0x89, 0xe2, 0xe8, 0x84, 0xe8, 0x92, 0x94,
]);

/** Complete .ots file: magic, version 1, SHA-256 file-hash operation and digest, then the timestamp. */
export function buildOts(digest, ts) {
  if (digest.length !== 32) throw new Error("digest must be 32 bytes");
  return concat(OTS_MAGIC, writeVaruint(1), Uint8Array.of(OP.sha256), digest, serializeTimestamp(ts));
}

export function parseOts(bytes) {
  const r = new Reader(bytes);
  if (!tagIs(r.take(OTS_MAGIC.length), OTS_MAGIC)) throw new Error("not an OpenTimestamps file");
  if (r.varuint() !== 1) throw new Error("unsupported .ots version");
  if (r.byte() !== OP.sha256) throw new Error("only SHA-256 proofs are supported");
  const digest = r.take(32).slice();
  const ts = readTimestamp(r, { n: MAX_ITEMS }, 0);
  if (!r.done) throw new Error("trailing bytes after timestamp");
  return { digest, ts };
}

// ---- calendar requests -----------------------------------------------------------------------------------------------------

const ACCEPT = "application/vnd.opentimestamps.v1";

/** Strips a trailing slash; accepts only `https://host[:port]` (the form the manifest allowlist uses). */
export function normalizeCalendar(url) {
  if (typeof url !== "string") return null;
  const t = url.trim().replace(/\/+$/, "");
  let u;
  try { u = new URL(t); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || (u.pathname && u.pathname !== "/")) return null;
  return u.origin.toLowerCase();
}

/** Keeps the entries of `list` that are valid and inside the allowlist, without duplicates. */
export function sanitizeCalendars(list, allowed) {
  const ok = new Set(allowed.map((a) => normalizeCalendar(a)).filter(Boolean));
  const out = [];
  for (const raw of list) {
    const n = normalizeCalendar(raw);
    if (n && ok.has(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

/** POST of the raw 32-byte digest; the response body is a serialized timestamp. */
export function stampRequest(calendar, digest) {
  return { url: `${calendar}/digest`, method: "POST", headers: { Accept: ACCEPT, "Content-Type": "application/octet-stream" }, body: digest };
}

/** GET of the commitment (lower-case hex); 200 with a timestamp when complete, 404 while pending. */
export function upgradeRequest(calendar, commitment) {
  return { url: `${calendar}/timestamp/${bytesToHex(commitment)}`, method: "GET", headers: { Accept: ACCEPT } };
}

/**
 * Submits `digest` to each calendar through `send(request) -> { status, body }`.
 * Returns the .ots bytes and the calendars that answered, or throws when none did.
 */
export async function stampDigest(digest, calendars, send) {
  const root = { items: [] };
  const used = [];
  const failed = [];
  for (const cal of calendars) {
    try {
      const res = await send(stampRequest(cal, digest));
      if (res.status !== 200) throw new Error(`status ${res.status}`);
      root.items.push(...parseTimestamp(res.body).items);
      used.push(cal);
    } catch (err) {
      failed.push({ calendar: cal, message: err && err.message ? String(err.message) : "failed" });
    }
  }
  if (!used.length) throw Object.assign(new Error("no calendar accepted the digest"), { failed });
  return { ots: buildOts(digest, root), calendars: used, failed };
}

/**
 * Asks each pending calendar for its completed timestamp. `allowed` limits which calendars may be contacted.
 * Returns the new .ots bytes (changed when `upgraded > 0`), the count and the Bitcoin heights now claimed.
 */
export async function upgradeProof(ots, allowed, send) {
  const { digest, ts } = parseOts(ots);
  const ok = new Set(allowed.map(normalizeCalendar).filter(Boolean));
  let upgraded = 0;
  const failed = [];
  for (const leaf of pendingLeaves(ts, digest)) {
    const cal = normalizeCalendar(leaf.uri);
    if (!cal || !ok.has(cal)) continue;
    try {
      const res = await send(upgradeRequest(cal, leaf.msg));
      if (res.status === 200) {
        replacePending(leaf, parseTimestamp(res.body));
        upgraded++;
      } else {
        if (res.status !== 404) failed.push({ calendar: cal, message: `status ${res.status}` });
      }
    } catch (err) {
      failed.push({ calendar: cal, message: err && err.message ? String(err.message) : "failed" });
    }
  }
  return { ots: upgraded ? buildOts(digest, ts) : ots, upgraded, pending: pendingLeaves(ts, digest).length, failed, heights: bitcoinHeights(ts) };
}
