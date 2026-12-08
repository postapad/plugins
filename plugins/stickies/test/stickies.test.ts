// Unit tests with the fake host. DOM-free: the view is a node tree, checked through findAll/textOf.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { startFakePlugin, type FakeNote } from "@postapad/plugin-api/testing";
import { createController } from "../src/controller.js";
import { previewLines, stripFrontmatter } from "../src/markdown.js";
import { filterChoices, moveInOrder, normalizePrefs, stickyColors, wallNotes } from "../src/model.js";
import { createPress } from "../src/press.js";
import { findAll, textOf } from "../src/vnode.js";

// The source manifest has no "files" (the build adds the hashes); the fake host needs them.
const HASH = `sha256-${"A".repeat(43)}=`;
const manifest = {
  ...JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url), "utf8")),
  files: { "main.js": HASH, "assets/icon.svg": HASH },
} as unknown;
const A = "01FAKE00000000000000000001";
const B = "01FAKE00000000000000000002";
const C = "01FAKE00000000000000000003";

const NOTES: FakeNote[] = [
  { id: A, title: "Groceries", pinned: true, color: "green", text: "# Groceries\n- [ ] milk\n- [x] eggs\nplain **bold** line\n" },
  { id: B, title: "Ideas", pinned: true, shape: "circle", topics: ["work"], group: "Work/Q1", text: "---\nid: x\n---\nsome idea" },
  { id: C, title: "Archive me", pinned: false, group: "Misc" },
];

type Node = { tag: string; props: Record<string, any>; children: unknown[] };

async function setup(options: Record<string, unknown> = {}) {
  const { host, client, hello } = await startFakePlugin({ manifest, notes: NOTES, ...options });
  let last: Node | null = null;
  const timers: { fn: () => void; ms: number }[] = [];
  const ctl = createController(client, hello, {
    render: (n: Node) => (last = n),
    setTimer: (fn: () => void, ms: number) => timers.push({ fn, ms }),
    clearTimer: () => {},
  });
  await ctl.start();
  const tree = () => last as Node;
  const stickies = () => findAll(tree() as any, (n) => n.props["data-testid"] === "sticky") as Node[];
  const flush = () => new Promise((r) => setTimeout(r, 10));
  return { host, client, ctl, tree, stickies, flush, timers };
}

describe("model", () => {
  const n = (id: string, title: string, extra = {}) => ({ id, title, group: "", topics: [], pinned: false, archived: false, ...extra }) as any;
  it("filters pinned by default and never shows archived notes", () => {
    const notes = [n("1", "a", { pinned: true }), n("2", "b", { pinned: true, archived: true }), n("3", "c")];
    expect(wallNotes(notes, normalizePrefs(null)).map((x: any) => x.id)).toEqual(["1"]);
    expect(wallNotes(notes, { filter: { kind: "all" }, order: [] }).map((x: any) => x.id)).toEqual(["1", "3"]);
  });
  it("orders by stored order, then title", () => {
    const notes = [n("1", "b", { pinned: true }), n("2", "a", { pinned: true }), n("3", "c", { pinned: true })];
    const prefs = { filter: { kind: "pinned" }, order: ["3"] };
    expect(wallNotes(notes, prefs).map((x: any) => x.id)).toEqual(["3", "2", "1"]);
  });
  it("group filter includes subgroups; topic filter matches topics", () => {
    const notes = [n("1", "a", { group: "Work/Q1" }), n("2", "b", { group: "Workshop" }), n("3", "c", { topics: ["x"] })];
    expect(wallNotes(notes, { filter: { kind: "group", value: "Work" }, order: [] }).map((x: any) => x.id)).toEqual(["1"]);
    expect(wallNotes(notes, { filter: { kind: "topic", value: "x" }, order: [] }).map((x: any) => x.id)).toEqual(["3"]);
    expect(filterChoices(notes).map((f: any) => f.kind)).toEqual(["pinned", "all", "group", "group", "topic"]);
  });
  it("moveInOrder swaps within the visible sequence and keeps the rest", () => {
    expect(moveInOrder(["z"], ["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c", "z"]);
    expect(moveInOrder(["z"], ["a", "b"], "a", -1)).toEqual(["z"]);
  });
  it("unknown colours fall back to yellow; dark scheme is darker", () => {
    expect(stickyColors("chartreuse", "light").bg).toBe(stickyColors("yellow", "light").bg);
    expect(stickyColors("blue", "dark").bg).not.toBe(stickyColors("blue", "light").bg);
  });
  it("normalizePrefs drops garbage", () => {
    expect(normalizePrefs({ filter: { kind: "group" }, order: [1, "a"] })).toEqual({ filter: { kind: "pinned" }, order: ["a"] });
  });
});

describe("markdown preview", () => {
  it("strips frontmatter and skips a heading that repeats the title", () => {
    expect(stripFrontmatter("---\nid: x\n---\nbody")).toBe("body");
    const lines = previewLines("# Groceries\n- [ ] milk\n- [x] eggs\ntext", "Groceries");
    expect(lines.map((l: any) => l.props.class)).toEqual(["ln check", "ln check done", "ln"]);
  });
  it("renders inline marks as elements and links as their text, never as HTML", () => {
    const [line] = previewLines("a **b** `c` [d](http://e.example) ![img](x.png)", "t") as any[];
    expect(textOf(line)).toBe("a b c d img");
    expect(line.children.filter((c: any) => typeof c === "object").map((c: any) => c.tag)).toEqual(["strong", "code"]);
    const [lt] = previewLines("<b>x</b> <script>1</script>", "t") as any[];
    expect(textOf(lt)).toContain("<b>");
  });
  it("limits lines and line length", () => {
    expect(previewLines("a\nb\nc\nd", "t", 2)).toHaveLength(2);
    expect(textOf(previewLines("x".repeat(300), "t", 1, 20)[0] as any)).toHaveLength(20);
  });
});

describe("press", () => {
  it("long press fires once and swallows the click; a tap does not fire", () => {
    const timers: (() => void)[] = [];
    const onLong = vi.fn();
    const p = createPress({ onLong, setTimer: (f: () => void) => timers.push(f), clearTimer: () => {} });
    p.down(0, 0);
    timers[0]!();
    p.up();
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(p.contextMenu()).toBe(true);
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(p.click()).toBe(false);
    expect(p.click()).toBe(true);
  });
  it("moving away cancels", () => {
    let cleared = 0;
    const p = createPress({ onLong: vi.fn(), setTimer: () => 1, clearTimer: () => cleared++ });
    p.down(0, 0);
    p.move(30, 0);
    expect(cleared).toBeGreaterThan(0);
  });
});

describe("controller with the fake host", () => {
  it("shows pinned notes only and loads previews", async () => {
    const { stickies, flush } = await setup();
    await flush();
    const cards = stickies();
    expect(cards.map((c) => c.props["data-note"]).sort()).toEqual([A, B]);
    const groceries = cards.find((c) => c.props["data-note"] === A)!;
    expect(textOf(groceries as any)).toContain("milk");
    expect(groceries.props.style["--sb-bg"]).toBe(stickyColors("green", "light").bg);
    expect(cards.find((c) => c.props["data-note"] === B)!.props.class).toContain("circle");
  });

  it("tap opens the note in the app", async () => {
    const { host, ctl, flush } = await setup();
    ctl.actions.open(A);
    await flush();
    expect(host.opened.map((o) => o.id)).toEqual([A]);
  });

  it("unpin and colour write only the frontmatter keys through items.apply", async () => {
    const { host, ctl, flush, stickies } = await setup();
    await ctl.actions.setColor(A, "blue");
    expect(host.note(A).summary.color).toBe("blue");
    await ctl.actions.togglePin(B);
    await flush();
    expect(stickies().map((c) => c.props["data-note"])).toEqual([A]);
    const apply = host.calls.filter((c) => c.method === "items.apply");
    expect(apply).toHaveLength(2);
    expect((apply[1]!.params as any).ops).toEqual([{ op: "setNoteKeys", keys: { pinned: false } }]);
  });

  it("read-only vault: shows a message and changes nothing", async () => {
    const { ctl, tree, stickies } = await setup({ readOnly: true });
    await ctl.actions.togglePin(A);
    expect(textOf(tree() as any)).toContain("cannot be changed");
    expect(stickies()).toHaveLength(2);
  });

  it("change stream adds a newly pinned note", async () => {
    const { host, stickies, flush } = await setup();
    host.editNote({ id: C, pinned: true });
    await flush();
    expect(stickies().map((c) => c.props["data-note"])).toContain(C);
  });

  it("reordering is stored in plugin storage and survives a restart", async () => {
    const { ctl, host } = await setup();
    const before = ctl.wall().map((n: any) => n.id);
    ctl.actions.move(before[1], -1);
    await new Promise((r) => setTimeout(r, 10));
    const second = await setup({ storage: { prefs: host.storageData().prefs } });
    expect(second.ctl.wall().map((n: any) => n.id)).toEqual([before[1], before[0]]);
  });

  it("filter choice is stored and shows other notes", async () => {
    const { ctl, stickies } = await setup();
    ctl.actions.setFilter("group:Work");
    expect(stickies().map((c) => c.props["data-note"])).toEqual([B]);
    ctl.actions.setFilter("all");
    expect(stickies()).toHaveLength(3);
  });

  it("long press path opens the sheet with pin, colour and move actions", async () => {
    const { ctl, tree } = await setup();
    ctl.actions.openSheet(A);
    const ids = findAll(tree() as any, (n) => typeof n.props["data-testid"] === "string").map((n: any) => n.props["data-testid"]);
    expect(ids).toEqual(expect.arrayContaining(["sheet", "act-open", "act-pin", "act-color", "act-earlier", "act-later", "act-close"]));
    ctl.actions.toggleColors();
    expect(findAll(tree() as any, (n) => /^color-/.test(n.props["data-testid"] ?? ""))).toHaveLength(9);
  });

  it("without notes.read it shows the permission message and makes no snapshot call", async () => {
    const { host, tree } = await setup({ granted: ["storage"] });
    expect(textOf(tree() as any)).toContain("permission");
    expect(host.calls.some((c) => c.method === "notes.snapshot")).toBe(false);
  });

  it("without notes.read.text the stickies still show titles", async () => {
    const { host, stickies, flush } = await setup({ granted: ["notes.read", "items.write", "storage"] });
    await flush();
    expect(stickies()).toHaveLength(2);
    expect(host.calls.some((c) => c.method === "notes.getText")).toBe(false);
  });

  it("Korean locale uses Korean strings", async () => {
    const { tree } = await setup({ locale: "ko", notes: [] });
    expect(textOf(tree() as any)).toContain("고정한 노트가 아직 없어요");
  });
});
