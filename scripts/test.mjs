// Runs every plugin's unit tests with the vitest of a Postapad checkout (POSTAPAD_CHECKOUT, default ../postapad).
// Extra arguments go to vitest, for example `npm test -- plugins/kanban`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { ROOT } from "./lib.mjs";

const checkout = resolve(process.env.POSTAPAD_CHECKOUT ?? join(ROOT, "..", "postapad"));
const bin = join(checkout, "node_modules", "vitest", "vitest.mjs");
if (!existsSync(bin)) {
  console.error(`vitest not found at ${bin}. Set POSTAPAD_CHECKOUT to a Postapad checkout with its dependencies installed.`);
  process.exit(1);
}
const r = spawnSync(process.execPath, [bin, "run", "--config", join(ROOT, "vitest.config.mjs"), ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, POSTAPAD_CHECKOUT: checkout },
});
process.exit(r.status ?? 1);
