// Runs the plugin's unit tests with the Postapad checkout's vitest and the plugin-api package (fake host).
// From the plugins repository root, with a Postapad checkout next to it (or POSTAPAD_DIR set):
//   node <postapad>/node_modules/vitest/vitest.mjs run --config plugins/kanban/vitest.config.mjs
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const postapad = resolve(process.env.POSTAPAD_DIR ?? resolve(here, "../../../postapad"));
const api = resolve(postapad, "packages/plugin-api/src");

export default {
  root: here,
  resolve: {
    alias: [
      { find: "@postapad/plugin-api/testing", replacement: resolve(api, "testing.ts") },
      { find: "@postapad/plugin-api", replacement: resolve(api, "index.ts") },
    ],
  },
  server: { fs: { allow: [here, postapad] } },
  test: { include: ["test/**/*.test.js"], globals: true, environment: "node" },
};
