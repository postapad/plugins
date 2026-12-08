// Ed25519 signing with Node's built-in crypto. The private key is never stored in this repo.
//   node scripts/sign.mjs keygen <dir-outside-repo>   create a key pair (owner, once)
//   node scripts/sign.mjs sign                         sign dist/*.postapad-plugin in place
// Key input: POSTAPAD_PLUGIN_KEY_FILE (path to a PKCS#8 PEM) or POSTAPAD_PLUGIN_KEY (the PEM text, e.g. a CI secret).
// The signature file is {"v":1,"alg":"ed25519","key":"<base64 raw public key>","sig":"<base64 of the 64-byte signature>"},
// the signature being over the exact bytes of manifest.json. The key id the app trusts is the full SHA-256 of the raw key
// (64 hex characters, printed by keygen and sign): the app compares all of it, never a prefix.
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DIST, ROOT, makeZip, readZip, sri } from "./lib.mjs";

/** Raw 32-byte ed25519 public key of a private or public key object. */
export function rawPublicKey(key) {
  return (key.type === "public" ? key : createPublicKey(key)).export({ type: "spki", format: "der" }).subarray(-32);
}

export const keyId = (raw) => createHash("sha256").update(raw).digest("hex");

export function signBytes(bytes, pem) {
  const priv = createPrivateKey(pem);
  const sig = edSign(null, bytes, priv).toString("base64");
  return JSON.stringify({ v: 1, alg: "ed25519", key: rawPublicKey(priv).toString("base64"), sig }) + "\n";
}

export function readKeyPem() {
  if (process.env.POSTAPAD_PLUGIN_KEY) return process.env.POSTAPAD_PLUGIN_KEY;
  if (process.env.POSTAPAD_PLUGIN_KEY_FILE) return readFileSync(process.env.POSTAPAD_PLUGIN_KEY_FILE, "utf8");
  throw new Error("Set POSTAPAD_PLUGIN_KEY_FILE (path) or POSTAPAD_PLUGIN_KEY (PEM text).");
}

function keygen(outDir) {
  if (!outDir) throw new Error("usage: keygen <directory outside this repository>");
  const dir = resolve(outDir);
  const rel = relative(ROOT, dir);
  if (!rel.startsWith("..") && !rel.startsWith("/") && !/^[A-Za-z]:/.test(rel)) throw new Error("Refusing: choose a directory outside the repository.");
  mkdirSync(dir, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(join(dir, "postapad-plugin-signing.pem"), privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
  writeFileSync(join(dir, "postapad-plugin-signing.pub.pem"), publicKey.export({ type: "spki", format: "pem" }), { flag: "wx" });
  console.log(`Key id: ${keyId(rawPublicKey(publicKey))} (put it in the app's trusted key list).`);
  console.log(`Wrote the key pair to ${dir}. Keep the .pem private key secret; commit only the .pub.pem as signing/plugin-signing.pub.pem.`);
}

function signDist() {
  const pem = readKeyPem();
  const indexPath = join(DIST, "index.json");
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  for (const entry of index.plugins) {
    const path = join(DIST, entry.file);
    const files = readZip(readFileSync(path));
    files.set("signature", Buffer.from(signBytes(files.get("manifest.json"), pem)));
    const zip = makeZip([...files].map(([name, data]) => ({ name, data })));
    writeFileSync(path, zip);
    writeFileSync(join(DIST, entry.id, "signature"), files.get("signature"));
    Object.assign(entry, { size: zip.length, sha256: sri(zip), signed: true });
    console.log(`signed ${entry.file}`);
  }
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n");
}

export const publicKeyFromPem = (pem) => createPublicKey(pem);

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "keygen") keygen(arg);
  else if (cmd === "sign") signDist();
  else { console.error("usage: sign.mjs keygen <dir> | sign"); process.exit(2); }
}
