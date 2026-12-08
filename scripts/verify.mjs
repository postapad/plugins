// Verifies dist/: every package's files match manifest hashes, index.json matches the packages, and signatures
// verify against signing/plugin-signing.pub.pem when that file exists. Needs no secrets.
import { createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DIST, ROOT, readZip, sri } from "./lib.mjs";
import { rawPublicKey } from "./sign.mjs";

const problems = [];
const pubPath = join(ROOT, "signing", "plugin-signing.pub.pem");
const pub = existsSync(pubPath) ? createPublicKey(readFileSync(pubPath, "utf8")) : null;
const index = JSON.parse(readFileSync(join(DIST, "index.json"), "utf8"));
for (const e of index.plugins) {
  const bytes = readFileSync(join(DIST, e.file));
  if (sri(bytes) !== e.sha256) problems.push(`${e.file}: sha256 differs from index.json`);
  if (bytes.length !== e.size) problems.push(`${e.file}: size differs from index.json`);
  const files = readZip(bytes);
  const manifest = JSON.parse(files.get("manifest.json").toString("utf8"));
  if (manifest.id !== e.id || manifest.version !== e.version) problems.push(`${e.file}: manifest differs from index.json`);
  for (const [path, hash] of Object.entries(manifest.files)) {
    if (!files.has(path)) problems.push(`${e.file}: missing ${path}`);
    else if (sri(files.get(path)) !== hash) problems.push(`${e.file}: hash mismatch for ${path}`);
  }
  const allowed = new Set(["manifest.json", "signature", "LICENSE", ...Object.keys(manifest.files)]);
  for (const name of files.keys()) if (!allowed.has(name)) problems.push(`${e.file}: unlisted file ${name}`);
  if (e.signed) {
    const sig = files.get("signature");
    if (!sig) problems.push(`${e.file}: index says signed but no signature`);
    else {
      let o = null;
      try { o = JSON.parse(sig.toString("utf8")); } catch { /* reported below */ }
      if (!o || o.v !== 1 || o.alg !== "ed25519" || typeof o.key !== "string" || typeof o.sig !== "string")
        problems.push(`${e.file}: signature file is not {"v":1,"alg":"ed25519","key","sig"}`);
      else if (pub && !Buffer.from(o.key, "base64").equals(rawPublicKey(pub)))
        problems.push(`${e.file}: signed with a key other than signing/plugin-signing.pub.pem`);
      else if (!verify(null, files.get("manifest.json"), createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(o.key, "base64")]), format: "der", type: "spki" }), Buffer.from(o.sig, "base64")))
        problems.push(`${e.file}: bad signature`);
    }
  } else if (files.has("signature")) problems.push(`${e.file}: has signature but index says unsigned`);
}
if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
console.log(`verified ${index.plugins.length} package(s)`);
