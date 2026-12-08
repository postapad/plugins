// Runs the plugin's tests against a Postapad checkout (POSTAPAD_CHECKOUT) for vitest and the plugin API.
import { join, resolve } from "node:path";

const checkout = resolve(process.env.POSTAPAD_CHECKOUT ?? "../../../postapad");
const api = join(checkout, "packages", "plugin-api", "src");

export default {
  resolve: {
    alias: {
      "@postapad/plugin-api/testing": join(api, "testing.ts"),
      "@postapad/plugin-api": join(api, "index.ts"),
      vitest: join(checkout, "node_modules", "vitest", "dist", "index.js"),
    },
  },
  server: { fs: { strict: false } },
  test: { include: ["test/**/*.test.js"] },
};
