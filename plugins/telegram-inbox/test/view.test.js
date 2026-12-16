import { startFakePlugin } from "@postapad/plugin-api/testing";
import { mountSettings } from "../src/settings.js";
import { corpus, manifest } from "./helpers.js";
import { entryModel, searchNotes } from "../src/entry.js";
import { mount } from "../src/view.js";
import { makeT } from "../src/i18n.js";

// A tiny DOM: just enough for the view's createElement/append/replaceChildren.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.classList = {}; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.listeners ??= {}; this.listeners[k] = f; }
  append(...kids) { for (const k of kids) this.children.push(typeof k === "string" ? new Text(k) : k === null || k === undefined ? new Text(String(k)) : k); }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  get textContent() { return this.children.map((c) => c.textContent).join(" "); }
  set textContent(v) { this.children = [new Text(v)]; }
}
class Text { constructor(v) { this.textContent = v; } }

function installDom() {
  const body = new Node("body");
  globalThis.document = {
    body, activeElement: null, visibilityState: "visible",
    createElement: (t) => { const n = new Node(t); if (t === "select") Object.defineProperty(n, "value", { get() { const o = n.children.filter((c) => c.tag === "option"); return (o.find((x) => x.selected) ?? o[0])?.value ?? ""; } }); return n; }, createElementNS: (_n, t) => new Node(t), createTextNode: (v) => new Text(v),
    addEventListener() {},
  };
  return body;
}

function fakeController(over = {}) {
  return {
    mode: "direct", state: "linked", full: false, fetching: false, paired: true, revoked: false, error: null, lastFetch: null,
    notes: [], noteList: [], groupList: [], processed: [], prefs: { autoPlace: false },
    items: [{ id: "a", status: "ok", received: "2026-12-16T10:00:00Z", message: { text: "waiting message one" }, resolution: { action: "ask", reason: "no-target" }, options: [{ key: "discard", type: "discard" }], selected: "discard", picks: {} }],
    onChange: () => () => {},
    ...over,
  };
}

describe("Inbox view", () => {
  afterEach(() => { delete globalThis.document; });

  it("mounts before the session has a controller, then renders the waiting messages once it arrives", () => {
    const body = installDom();
    const swaps = [];
    const session = { ctl: null, onSwap: (fn) => { swaps.push(fn); return () => {}; } };
    expect(() => mount(session, { t: makeT("en"), client: { call: async () => ({}) }, locale: "en" })).not.toThrow();
    for (const fn of swaps) fn(fakeController());
    expect(body.textContent).toContain("waiting message one");
  });
});

describe("settings page", () => {
  afterEach(() => { delete globalThis.document; });

  it("shows no stray text under the auto-place checkbox for a linked direct setup", async () => {
    const body = installDom();
    const { client } = await startFakePlugin({
      manifest: manifest(), notes: corpus.notes, rateLimits: false,
      deviceStorage: {
        prefs: { mode: "direct" }, "direct.token": "123456:ABCdefGHIjklMNOpqrsTUVwxyz0123456789",
        "direct.bot": { id: 42, username: "mybot" }, "direct.owner": { userId: 7, name: "Ada", username: "ada" },
      },
      fetch: async () => ({ status: 200, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify({ ok: true, result: [] })) }),
    });
    await mountSettings({ client, t: makeT("en"), locale: "en", deviceName: "Postapad" });
    const text = body.textContent;
    expect(text).toContain(makeT("en")("autoPlace"));
    expect(text).not.toMatch(/\bnull\b|undefined/);
  });
});

describe("Inbox entry", () => {
  const item = (options, selected = options[0].key, over = {}) => ({ id: "a", status: "ok", received: "2026-12-16T10:00:00Z", message: { text: "hello" }, resolution: { action: "ask", reason: "none" }, options, selected, picks: {}, ...over });
  const NEW = { key: "new:null", type: "new", group: null, title: null };
  const PICK = { key: "pickNote", type: "pickNote" };
  const DISCARD = { key: "discard", type: "discard" };
  const cand = (n) => ({ key: `append:${n}`, type: "append", note: n });

  it("maps the options to buttons: candidates (max 3, hint first), search only without candidates", () => {
    const m = entryModel(item([cand("1"), cand("2"), cand("3"), cand("4"), NEW, PICK, DISCARD]));
    expect(m.candidates.map((o) => o.note)).toEqual(["1", "2", "3"]);
    expect(m.primary).toBe("append:1");
    expect(m.searchable).toBe(false);
    const none = entryModel(item([NEW, PICK, DISCARD]));
    expect(none).toMatchObject({ primary: "new", searchable: true, candidates: [] });
    expect(entryModel(item([PICK, NEW, DISCARD])).primary).toBe("search");
  });

  it("preselects the hinted group, or creating it when it does not exist yet", () => {
    const known = entryModel(item([{ key: "new:travel", type: "new", group: "travel", title: "T" }, PICK, DISCARD]));
    expect(known.groupDefault).toEqual({ group: "travel", create: false });
    const create = entryModel(item([{ key: "createGroup:travel", type: "createGroup", group: "travel", title: "T" }, NEW, DISCARD]));
    expect(create.groupDefault).toEqual({ group: "travel", create: true });
    expect(create.createGroup).toEqual({ group: "travel" });
  });

  it("searches note titles without regard to case", () => {
    const notes = [{ id: "1", title: "Shopping" }, { id: "2", title: "Weekly sync" }];
    expect(searchNotes(notes, "SYNC").map((n) => n.id)).toEqual(["2"]);
    expect(searchNotes(notes, "").length).toBe(2);
  });

  it("draws one dropdown (the group) and plain buttons, and routes the clicks", () => {
    const body = installDom();
    const calls = [];
    const ctl = fakeController({
      groupList: ["home"], noteList: [], notes: [{ id: "1", title: "Shopping" }],
      placeNew: (...a) => calls.push(["new", ...a]), placeAppend: (...a) => calls.push(["append", ...a]), discard: (...a) => calls.push(["discard", ...a]),
      items: [item([cand("1"), NEW, PICK, DISCARD])],
    });
    mount({ ctl, onSwap: () => () => {} }, { t: makeT("en"), client: { call: async () => ({}) }, locale: "en" });
    const all = [];
    (function walk(n) { all.push(n); n.children.forEach((c) => c.children && walk(c)); })(body);
    expect(all.filter((n) => n.tag === "select")).toHaveLength(1);
    const btn = (label) => all.find((n) => n.tag === "button" && n.textContent.trim() === label);
    expect(btn("Add to “Shopping”").className).toContain("primary");
    expect(btn("New note")).toBeDefined();
    expect(btn("Discard").className).toContain("danger");
    btn("Add to “Shopping”").listeners.click();
    btn("Discard").listeners.click();
    expect(calls).toEqual([["append", "a", "1"], ["discard", "a"]]);
  });
});
