// One vitest setup for every plugin. `@postapad/plugin-api` (and `/testing`, the fake host) and vitest itself come
// from a Postapad checkout: POSTAPAD_CHECKOUT, default ../postapad next to this repository. Run it with `npm test`.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const checkout = resolve(process.env.POSTAPAD_CHECKOUT ?? join(here, "..", "postapad"));
const api = join(checkout, "packages", "plugin-api", "src");

export default {
  root: here,
  resolve: {
    alias: [
      { find: "@postapad/plugin-api/testing", replacement: join(api, "testing.ts") },
      { find: "@postapad/plugin-api", replacement: join(api, "index.ts") },
      { find: /^vitest$/, replacement: join(checkout, "node_modules", "vitest", "dist", "index.js") },
    ],
  },
  server: { fs: { strict: false } },
  test: { include: ["plugins/*/test/**/*.test.{js,ts}"], globals: true, environment: "node" },
};
