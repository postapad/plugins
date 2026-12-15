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

## Writing a plugin

The host loads `main.js` as a module and calls its exported `activate(port)` once, with the plugin's `MessagePort`. `shared/rpc.js` is a small dependency-free client for that port; import it with a relative path and the build bundles it into your `main.js` (so it needs esbuild, see Building):

```js
import { connect } from "../../../shared/rpc.js";

export async function activate(port) {
  const host = connect(port);
  const hello = await host.hello();                       // first call: announces the API version, returns locale etc.
  const snap = await host.call("notes.snapshot", {});     // any host method; rejects with RpcError (err.code)
  host.on("notes.changed", (delta) => { /* ... */ });     // host events; returns an unsubscribe function
  host.handle("command.run", ({ command }) => { /* ... */ }); // answer a host request (may be async)
  host.emit("editor.activity", { typing: true });         // send an event to the host
}
```

`call`, `on`, `handle` and `emit` use the same message shapes and error codes as `@postapad/plugin-api` (`docs/PLUGINS.md` in the Postapad repository); method and event names and their params come from that document. The client answers the host's `ping` itself. `hello-sample` shows the minimum.

## Building

Needs Node 22 or later and nothing else for plugins whose `src/main.js` has no imports.

```
npm run build     # dist/<id>-<version>.postapad-plugin and dist/index.json
npm run check     # bundle policy check
npm run verify    # hashes and index
```

Plugins that import other modules are bundled with [esbuild](https://esbuild.github.io/) (MIT). It is not a dependency of this repository; make it resolvable with either `npm install --no-save esbuild` or by pointing `POSTAPAD_ESBUILD` at an existing install directory (for example `postapad/node_modules/esbuild` in a Postapad checkout).

Each package is a zip of `manifest.json`, the bundled files, `LICENSE` and, when signed, `signature`. Output is reproducible: the same sources give the same bytes. `index.json` lists id, version, API version, publisher, permissions, network origins, file name, size and `sha256-<base64>` hash for each package.

## Tests

```
npm test                       # every plugin's unit tests
npm test -- plugins/kanban     # one plugin (extra arguments go to vitest)
```

Tests use `@postapad/plugin-api/testing` (the in-memory fake host) and vitest, both taken from a Postapad checkout with its dependencies installed. `vitest.config.mjs` at the root aliases `@postapad/plugin-api`, `@postapad/plugin-api/testing` and `vitest` to that checkout; point `POSTAPAD_CHECKOUT` at it (default `../postapad`, next to this repository). Test files live in `plugins/<id>/test/` and need no DOM.

## Bundle policy

License comments of bundled dependencies are written by esbuild to `<main>.LEGAL.txt` next to the bundle and shipped in the package (listed in `files`); the bundle check scans only the code.

Plugin frames have no network of their own. `check` fails the build when a bundle uses `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon`, `importScripts`, `eval`, `new Function`, dynamic `import()`, or HTML-string APIs such as `innerHTML`, or contains a URL whose origin is not listed in the manifest `net`. Use the host's brokered `net.fetch` for network access.

## Signing

Packages can be signed with an ed25519 key using Node's built-in crypto. The private key is never stored in this repository and CI never needs it.

Maintainer steps:

1. Generate a key pair outside the repository: `node scripts/sign.mjs keygen <directory>`.
2. Keep `postapad-plugin-signing.pem` private. Commit the public half as `signing/plugin-signing.pub.pem`; `npm run verify` then checks signatures against it.
3. Sign a release build locally:
   `POSTAPAD_PLUGIN_KEY_FILE=/path/to/postapad-plugin-signing.pem npm run build && npm run sign` (or set `POSTAPAD_PLUGIN_KEY` to the PEM text, e.g. from a secret).

Release builds are signed in CI instead: `.github/workflows/release.yml` runs when a tag `v<package.json version>` is pushed. It builds, checks, signs with the secret `POSTAPAD_PLUGIN_KEY` of the `plugin-signing` environment (usable only by `v*` tags), verifies, and publishes the packages and `index.json` as a GitHub Release. Set the secret once with `gh secret set POSTAPAD_PLUGIN_KEY --env plugin-signing -R postapad/plugins < postapad-plugin-signing.pem`.

The signature file is `{"v":1,"alg":"ed25519","key":"<base64 raw public key>","sig":"<base64 signature>"}`, the signature being over the exact bytes of `manifest.json`; the key id the app trusts is the full SHA-256 of the raw key (64 hex characters) (`keygen` prints it); since the manifest hashes every file, it covers the whole package.

## CI

`.github/workflows/ci.yml` builds, runs the bundle check and verifies hashes. It uses no secrets and uploads the packages and `index.json` as a workflow artifact.

## Licence

MIT, see `LICENSE`.
