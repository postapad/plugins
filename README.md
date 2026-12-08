# Postapad plugins

First-party plugins for [Postapad](https://github.com/postapad/postapad), plus the tooling that builds, checks and signs plugin packages. Plugins use only the public plugin API (`docs/PLUGINS.md` in the Postapad repository).

## Layout

```
plugins/<id>/manifest.json   manifest without "files" (the build adds the hashes)
plugins/<id>/src/main.js     entry point, bundled to one ES module
plugins/<id>/assets/         optional static files
scripts/build.mjs            bundle + manifest + .postapad-plugin zip + dist/index.json
scripts/check.mjs            rejects network APIs and HTML-string sinks in built bundles
scripts/verify.mjs           re-checks hashes, index.json and (if present) signatures
scripts/sign.mjs             ed25519 key generation and signing
signing/                     public key only
```

The folder name must equal the manifest `id`. `hello-sample` is a minimal plugin to copy.

## Building

Needs Node 22 or later and nothing else for plugins whose `src/main.js` has no imports.

```
npm run build     # dist/<id>-<version>.postapad-plugin and dist/index.json
npm run check     # bundle policy check
npm run verify    # hashes and index
```

Plugins that import other modules are bundled with [esbuild](https://esbuild.github.io/) (MIT). It is not a dependency of this repository; make it resolvable with either `npm install --no-save esbuild` or by pointing `POSTAPAD_ESBUILD` at an existing install directory (for example `postapad/node_modules/esbuild` in a Postapad checkout).

Each package is a zip of `manifest.json`, the bundled files, `LICENSE` and, when signed, `signature`. Output is reproducible: the same sources give the same bytes. `index.json` lists id, version, API version, publisher, permissions, network origins, file name, size and `sha256-<base64>` hash for each package.

## Bundle policy

Plugin frames have no network of their own. `check` fails the build when a bundle uses `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, `eval`, `new Function`, dynamic `import()`, or HTML-string APIs such as `innerHTML`, or contains a URL whose origin is not listed in the manifest `net`. Use the host's brokered `net.fetch` for network access.

## Signing

Packages can be signed with an ed25519 key using Node's built-in crypto. The private key is never stored in this repository and CI never needs it.

Maintainer steps:

1. Generate a key pair outside the repository: `node scripts/sign.mjs keygen <directory>`.
2. Keep `postapad-plugin-signing.pem` private. Commit the public half as `signing/plugin-signing.pub.pem`; `npm run verify` then checks signatures against it.
3. Sign a release build locally:
   `POSTAPAD_PLUGIN_KEY_FILE=/path/to/postapad-plugin-signing.pem npm run build && npm run sign` (or set `POSTAPAD_PLUGIN_KEY` to the PEM text, e.g. from a secret).

The signature file is the base64 ed25519 signature over the exact bytes of `manifest.json`; since the manifest hashes every file, it covers the whole package.

## CI

`.github/workflows/ci.yml` builds, runs the bundle check and verifies hashes. It uses no secrets and uploads the packages and `index.json` as a workflow artifact.

## Licence

MIT, see `LICENSE`.
