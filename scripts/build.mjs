// Builds every plugins/<id>/ into dist/<id>/ (staging), dist/<id>-<version>.postapad-plugin and dist/index.json.
// Bundling: esbuild when available (npm package `esbuild`, or the directory in POSTAPAD_ESBUILD), otherwise a
// single source file without imports is copied as is. Signing: set POSTAPAD_PLUGIN_KEY_FILE (see README) or run `npm run sign`.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DIST, PLUGINS_DIR, ROOT, listPlugins, makeZip, readJson, sri, walk } from "./lib.mjs";
import { signBytes } from "./sign.mjs";

async function loadEsbuild() {
  const dir = process.env.POSTAPAD_ESBUILD;
  try {
    if (dir) return await import(pathToFileURL(join(resolve(dir), "lib", "main.js")).href);
    return await import("esbuild");
  } catch {
    return null;
  }
}

async function bundle(esbuild, entry, outfile, id) {
  const src = readFileSync(entry, "utf8");
  if (esbuild) {
    await esbuild.build({
      entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022",
      minify: false, legalComments: "external", sourcemap: false, logLevel: "warning",
    });
    return;
  }
  if (/^\s*import\s|\bimport\s*\(|^\s*export\s+.*\sfrom\s/m.test(src)) {
    throw new Error(`${id}: src/main.js has imports but esbuild was not found (see README, "Building").`);
  }
  writeFileSync(outfile, src);
}

export async function buildAll() {
  const esbuild = await loadEsbuild();
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });
  const keyFile = process.env.POSTAPAD_PLUGIN_KEY_FILE;
  const index = [];
  for (const id of listPlugins()) {
    const dir = join(PLUGINS_DIR, id);
    const manifest = readJson(join(dir, "manifest.json"));
    if (manifest.id !== id) throw new Error(`${id}: manifest id "${manifest.id}" must equal the folder name`);
    const stage = join(DIST, id);
    mkdirSync(stage, { recursive: true });
    const main = manifest.main;
    await bundle(esbuild, join(dir, "src", "main.js"), join(stage, main), id);
    const assets = existsSync(join(dir, "assets")) ? walk(join(dir, "assets")) : [];
    for (const a of assets) {
      mkdirSync(join(stage, "assets", a, ".."), { recursive: true });
      copyFileSync(join(dir, "assets", a), join(stage, "assets", a));
    }
    copyFileSync(existsSync(join(dir, "LICENSE")) ? join(dir, "LICENSE") : join(ROOT, "LICENSE"), join(stage, "LICENSE"));
    const files = {};
    // esbuild moves license comments of bundled dependencies to <main>.LEGAL.txt; ship it (listed in "files", so hashed and signed).
    const legal = existsSync(join(stage, main + ".LEGAL.txt")) ? [main + ".LEGAL.txt"] : [];
    for (const f of [main, ...legal, ...assets.map((a) => "assets/" + a)].sort()) files[f] = sri(readFileSync(join(stage, f)));
    const out = { ...manifest, files };
    const manifestBytes = Buffer.from(JSON.stringify(out, null, 2) + "\n", "utf8");
    writeFileSync(join(stage, "manifest.json"), manifestBytes);
    if (keyFile) writeFileSync(join(stage, "signature"), signBytes(manifestBytes, readFileSync(keyFile, "utf8")));
    const names = ["manifest.json", "LICENSE", ...Object.keys(files), ...(keyFile ? ["signature"] : [])];
    const zip = makeZip(names.map((name) => ({ name, data: readFileSync(join(stage, name)) })));
    const pkg = `${id}-${manifest.version}.postapad-plugin`;
    writeFileSync(join(DIST, pkg), zip);
    index.push({
      id, version: manifest.version, api: manifest.api, publisher: manifest.publisher, name: manifest.name,
      description: manifest.description, permissions: manifest.permissions ?? [], net: manifest.net ?? [],
      file: pkg, size: zip.length, sha256: sri(zip), signed: Boolean(keyFile),
    });
    console.log(`built ${pkg} (${zip.length} bytes)${keyFile ? " signed" : " unsigned"}`);
  }
  writeFileSync(join(DIST, "index.json"), JSON.stringify({ indexVersion: 1, plugins: index }, null, 2) + "\n");
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await buildAll();
