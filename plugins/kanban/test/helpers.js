import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakePlugin } from "@postapad/plugin-api/testing";
import { Controller } from "../src/controller.js";
import { normalizeBoard } from "../src/model.js";

const here = dirname(fileURLToPath(import.meta.url));
const HASH = `sha256-${"A".repeat(43)}=`;

export const A = "01HZZZZZZZZZZZZZZZZZZZZZZA";
export const B = "01HZZZZZZZZZZZZZZZZZZZZZZB";

export function manifest() {
  const m = JSON.parse(readFileSync(join(here, "..", "manifest.json"), "utf8"));
  return { ...m, files: { "main.js": HASH, "assets/icon.svg": HASH } };
}

export const lab = (text, ...names) => ({
  kind: "label",
  text,
  labels: names.map((n) => (typeof n === "string" ? { name: n, resolved: false } : n)),
});

export function board(over = {}) {
  return normalizeBoard({
    id: "b1", name: "Test", query: "", mode: "labels", inbox: null,
    columns: [
      { id: "c-todo", label: "todo", title: "todo" },
      { id: "c-doing", label: "doing", title: "doing" },
      { id: "c-done", label: "done", title: "done", resolves: true },
    ],
    ...over,
  });
}

/** A fake host with the kanban manifest, a stored board and a started controller. */
export async function setup({ notes, boardOver, storage = {}, ...hostOpts }) {
  const b = board(boardOver);
  const { host, client } = await startFakePlugin({
    manifest: manifest(),
    notes,
    storage: { boards: { boards: [b], active: b.id }, ...storage },
    ...hostOpts,
  });
  const ctl = new Controller(client);
  await ctl.start();
  return { host, client, ctl, board: b };
}

export const cardsOf = (ctl, colId) => ctl.columns().find((c) => c.id === colId)?.cards.map((c) => c.text) ?? [];
