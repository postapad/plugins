import { afterEach, describe, expect, it } from "vitest";
import { startFakePlugin } from "@postapad/plugin-api/testing";
import { createController } from "../src/controller.js";
import { forwardable } from "../src/app.js";
import manifest from "../manifest.json" with { type: "json" };

const N1 = "01HZZZZZZZZZZZZZZZZZZZZZZA";
const N2 = "01HZZZZZZZZZZZZZZZZZZZZZZB";
const NOW = () => new Date(2026, 2, 10);
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const files = { "main.js": `sha256-${"A".repeat(43)}=` };

const notes = () => [
  {
    id: N1, title: "Launch", start: "2026-03-02", due: "2026-03-06",
    items: [
      { kind: "dated", text: "write copy", start: "2026-03-03", due: "2026-03-05" },
      { kind: "dated", text: "ship", due: "2026-03-06" },
      { kind: "checkbox", text: "no dates" },
    ],
  },
  { id: N2, title: "Other", items: [{ kind: "dated", text: "later", start: "2026-03-20" }] },
];

let made = [];
async function setup(options = {}) {
  const toasts = [];
  const { host, client } = await startFakePlugin({ manifest: { ...manifest, files }, notes: notes(), ...options });
  const controller = createController({ client, now: NOW, onToast: (s) => toasts.push(s) });
  made.push(controller);
  await controller.start();
  return { host, client, controller, toasts };
}
afterEach(() => { for (const c of made) c.dispose(); made = []; });

describe("loading", () => {
  it("shows dated notes and items only", async () => {
    const { controller } = await setup();
    expect(controller.state.status).toBe("ready");
    const rows = controller.rows();
    expect(rows.map((r) => r.title)).toEqual(["Launch", "write copy", "ship", "later"]);
    expect(rows.map((r) => r.shape)).toEqual(["bar", "bar", "milestone", "open"]);
  });

  it("pages through the snapshot", async () => {
    const { controller } = await setup({ pageSize: 1 });
    expect(controller.rows()).toHaveLength(4);
  });

  it("reports a missing read permission", async () => {
    const { controller } = await setup({ granted: ["items.write"] });
    expect(controller.state.status).toBe("denied");
  });

  it("restores and saves preferences", async () => {
    const { controller, host } = await setup({ storage: { prefs: { zoom: "month", groupBy: "label", hideDone: true } } });
    expect(controller.state.prefs).toEqual({ zoom: "month", groupBy: "label", hideDone: true });
    controller.setPrefs({ zoom: "day" });
    await wait();
    expect(host.calls.some((c) => c.method === "storage.set")).toBe(true);
  });

  it("follows changes made elsewhere", async () => {
    const { controller, host } = await setup();
    host.editNote({ id: N2, items: [{ kind: "dated", text: "later", due: "2026-03-25" }] });
    await wait(20);
    expect(controller.rows().find((r) => r.title === "later").shape).toBe("milestone");
    host.removeNote(N2);
    await wait(20);
    expect(controller.rows().some((r) => r.title === "later")).toBe(false);
  });
});

describe("writing dates", () => {
  it("drag-shift sends one setDates op for the item and keeps the other date", async () => {
    const { controller, host } = await setup();
    const row = controller.rows().find((r) => r.title === "write copy");
    const status = await controller.commit(row, { start: "2026-03-05", due: "2026-03-07" });
    expect(status).toBe("ok");
    const apply = host.calls.filter((c) => c.method === "items.apply");
    expect(apply).toHaveLength(1);
    expect(apply[0].params.ops).toEqual([{ op: "setDates", target: row.target, start: "2026-03-05", due: "2026-03-07" }]);
    expect(host.note(N1).items[0]).toMatchObject({ start: "2026-03-05", due: "2026-03-07" });
  });

  it("resizing writes only the changed end", async () => {
    const { controller, host } = await setup();
    const row = controller.rows().find((r) => r.title === "write copy");
    await controller.commit(row, { due: "2026-03-09" });
    const op = host.calls.find((c) => c.method === "items.apply").params.ops[0];
    expect(op).not.toHaveProperty("start");
    expect(host.note(N1).items[0]).toMatchObject({ start: "2026-03-03", due: "2026-03-09" });
  });

  it("writes note-level dates with target note", async () => {
    const { controller, host } = await setup();
    const row = controller.rows().find((r) => r.kind === "note");
    await controller.commit(row, { start: "2026-03-03", due: "2026-03-07" });
    expect(host.calls.find((c) => c.method === "items.apply").params.ops[0].target).toBe("note");
    expect(host.note(N1).summary).toMatchObject({ start: "2026-03-03", due: "2026-03-07" });
  });

  it("shows the new dates at once, before the host answers", async () => {
    const { controller } = await setup();
    const row = controller.rows().find((r) => r.title === "ship");
    const done = controller.commit(row, { due: "2026-03-08" });
    expect(controller.rows().find((r) => r.title === "ship").to).toBe("2026-03-08");
    await done;
  });

  it("two quick moves of one row both apply", async () => {
    const { controller, host } = await setup();
    const row = controller.rows().find((r) => r.title === "ship");
    const a = controller.commit(row, { due: "2026-03-07" });
    const b = controller.commit(controller.rows().find((r) => r.title === "ship"), { due: "2026-03-08" });
    expect(await Promise.all([a, b])).toEqual(["ok", "ok"]);
    expect(host.note(N1).items[1].due).toBe("2026-03-08");
  });

  it("goes back to the vault state when the note is read-only", async () => {
    const { controller, toasts } = await setup({ readOnly: true });
    const row = controller.rows().find((r) => r.title === "ship");
    expect(await controller.commit(row, { due: "2026-03-08" })).toBe("read-only");
    expect(toasts).toEqual(["read-only"]);
    expect(controller.rows().find((r) => r.title === "ship").to).toBe("2026-03-06");
  });

  it("refreshes after a stale fingerprint", async () => {
    const { controller, host, toasts } = await setup();
    const row = controller.rows().find((r) => r.title === "ship");
    // The line is rewritten behind the chart's back and the change event never reaches it.
    host.editNote({ id: N1, items: [{ kind: "dated", text: "ship it", due: "2026-03-12" }] });
    const status = await controller.commit({ ...row, line: 99, target: "gone" }, { due: "2026-03-08" });
    expect(status).toBe("stale");
    expect(toasts).toContain("stale");
    expect(controller.rows().find((r) => r.title === "ship it").to).toBe("2026-03-12");
  });
});

describe("forwardable", () => {
  const ev = (o) => ({ key: "x", code: "KeyX", ...o });
  it("forwards shortcuts only, never typing or IME input", () => {
    expect(forwardable(ev({ ctrlKey: true }))).toMatchObject({ key: "x", ctrlKey: true });
    expect(forwardable(ev({ key: "Escape", code: "Escape" }))).not.toBe(null);
    expect(forwardable(ev({}))).toBe(null);
    expect(forwardable(ev({ ctrlKey: true, isComposing: true }))).toBe(null);
    expect(forwardable(ev({ key: "Control", code: "ControlLeft", ctrlKey: true }))).toBe(null);
  });
});
