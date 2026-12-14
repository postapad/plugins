// Opens a sealed inbox envelope: a 22-byte header (magic, version, flags, message id) followed by an age v1 file.
// Pure functions, no DOM. The library is age-encryption (BSD-3-Clause), bundled into main.js by the build.

import { Decrypter, generateIdentity, identityToRecipient } from "age-encryption";

export const MAX_ENVELOPE = 65536;
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** The ULID text of 16 big-endian bytes. */
export function ulidFromBytes(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  for (let i = 0; i < 26; i++) { out = ALPHABET[Number(n & 31n)] + out; n >>= 5n; }
  return out;
}

export function bytesFromBase64(text) {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const fail = (code) => ({ ok: false, code });

/**
 * Opens one envelope with the device's age identity.
 * Returns { ok: true, id, message } or { ok: false, code } with the codes of the contract (too-large, not-envelope,
 * corrupt, unsupported-version, wrong-key, envelope-mismatch).
 */
export async function openEnvelope(bytes, identity) {
  if (bytes.length > MAX_ENVELOPE) return fail("too-large");
  if (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x50 || bytes[2] !== 0x49 || bytes[3] !== 0x4e) return fail("not-envelope");
  if (bytes.length < 6) return fail("corrupt");
  if (bytes[4] !== 1 || bytes[5] !== 0) return fail("unsupported-version");
  if (bytes.length < 22) return fail("corrupt");
  const headerId = ulidFromBytes(bytes.subarray(6, 22));
  let plain;
  try {
    const d = new Decrypter();
    d.addIdentity(identity);
    plain = await d.decrypt(bytes.subarray(22));
  } catch (err) {
    return fail(/no identity matched/i.test(String(err && err.message)) ? "wrong-key" : "corrupt");
  }
  let message;
  try { message = JSON.parse(utf8.decode(plain)); } catch { return fail("corrupt"); }
  if (!message || typeof message !== "object" || Array.isArray(message) || !Number.isInteger(message.v)) return fail("corrupt");
  if (message.v !== 1) return fail("unsupported-version");
  if (typeof message.id !== "string" || !ULID_RE.test(message.id.toUpperCase()) || typeof message.source !== "string" || typeof message.text !== "string") return fail("corrupt");
  if (message.id.toUpperCase() !== headerId) return fail("envelope-mismatch");
  return { ok: true, id: headerId, message };
}

/** A new device key pair: the secret identity and its public recipient. */
export async function newKeyPair() {
  const identity = await generateIdentity();
  return { identity, recipient: await identityToRecipient(identity) };
}
