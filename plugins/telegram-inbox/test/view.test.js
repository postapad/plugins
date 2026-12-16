import { startFakePlugin } from "@postapad/plugin-api/testing";
import { mountSettings } from "../src/settings.js";
import { corpus, manifest } from "./helpers.js";
import { mount } from "../src/view.js";
import { makeT } from "../src/i18n.js";

// A tiny DOM: just enough for the view's createElement/append/replaceChildren.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.classList = {}; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener() {}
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
    createElement: (t) => new Node(t), createElementNS: (_n, t) => new Node(t), createTextNode: (v) => new Text(v),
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
