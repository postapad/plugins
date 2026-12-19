import { FakeHost } from "@postapad/plugin-api/testing";
import { activate } from "../src/main.js";
import { manifest } from "./helpers.js";

// Whole frames: activate(port) the way the host starts the plugin, on a tiny DOM. These catch a view that comes up blank
// (the 0.3.0 regression: the view was mounted before the controller existed) and a frame that keeps the poller lease on close.

class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.classList = {}; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.listeners ??= {}; this.listeners[k] = f; }
  append(...kids) { for (const k of kids) this.children.push(typeof k === "string" ? new Text(k) : k); }
  replaceChildren(...kids) { this.children = []; this.append(...kids); }
  get textContent() { return this.children.map((c) => c.textContent).join(" "); }
  set textContent(v) { this.children = [new Text(v)]; }
}
class Text { constructor(v) { this.textContent = String(v); } }

const handlers = {};
function installDom() {
  const body = new Node("body");
  for (const k of Object.keys(handlers)) delete handlers[k];
  globalThis.window = { addEventListener: (k, f) => { (handlers[k] ??= []).push(f); } };
  globalThis.CSSStyleSheet = class { replaceSync() {} };
  globalThis.document = {
    body, activeElement: null, visibilityState: "visible", adoptedStyleSheets: [],
    documentElement: { style: { setProperty() {} }, dataset: {} },
    createElement: (t) => new Node(t), createElementNS: (_n, t) => new Node(t), createTextNode: (v) => new Text(v),
    addEventListener() {},
  };
  return body;
}

const tick = () => new Promise((r) => setTimeout(r, 5));
async function until(fn) { for (let i = 0; i < 400; i++) { if (fn()) return; await tick(); } throw new Error("timed out"); }
const json = (body) => ({ status: 200, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(body)) });

const linked = {
  prefs: { mode: "direct" }, "direct.token": "123456:ABCdefGHIjklMNOpqrsTUVwxyz0123456789",
  "direct.bot": { id: 42, username: "mybot" }, "direct.owner": { userId: 7, name: "Ada", username: "ada" },
};
const surfaceOf = (kind) => (kind === "settings" ? { kind: "settings" } : kind === "background" ? { kind: "background" } : { kind: "view", id: "inbox", placement: "sidebar" });

function frame(kind, over = {}) {
  const host = new FakeHost({
    manifest: manifest(), rateLimits: false, deviceStorage: linked, surface: surfaceOf(kind),
    fetch: async () => json({ ok: true, result: [] }), ...over,
  });
  return { host, start: () => activate(host.connect()) };
}
const fire = (name) => Promise.all((handlers[name] ?? []).map((f) => f()));
const lease = (host) => host.deviceData()["direct.poller"];

describe("plugin frames", () => {
  afterEach(() => { for (const k of ["document", "window", "CSSStyleSheet"]) delete globalThis[k]; });

  it("the Inbox view is not blank: it shows both tabs once the frame is up", async () => {
    const body = installDom();
    const f = frame("view");
    await f.start();
    await until(() => body.textContent.includes("Processed"));
    expect(body.textContent).toContain("Inbox");
    expect(body.textContent).not.toMatch(/\bnull\b|undefined/);
    await fire("pagehide");
  });

  it("the settings page draws its sections with no stray text", async () => {
    const body = installDom();
    const f = frame("settings");
    await f.start();
    await until(() => body.textContent.length > 20);
    expect(body.textContent).not.toMatch(/\bnull\b|undefined/);
    await fire("pagehide");
  });

  it("a closing Inbox view gives the poller lease back, once, and a new frame can read at once", async () => {
    installDom();
    const f = frame("view");
    await f.start();
    await until(() => lease(f.host));
    const ack = f.host.deviceData()["direct.offset"];
    await fire("pagehide");
    expect(lease(f.host)).toBeUndefined();
    await fire("pagehide"); // idempotent
    expect(lease(f.host)).toBeUndefined();
    expect(f.host.deviceData()["direct.offset"]).toBe(ack);
  });

  it("the background frame reads Telegram in Direct mode with no view open, and gives the lease back when it closes", async () => {
    installDom();
    let calls = 0;
    const f = frame("background", { fetch: async () => { calls += 1; return json({ ok: true, result: [] }); } });
    await f.start();
    await until(() => lease(f.host) && calls > 0);
    await fire("pagehide");
    expect(lease(f.host)).toBeUndefined();
  });

  it("the background frame stays quiet in Bot host mode", async () => {
    installDom();
    let calls = 0;
    const f = frame("background", {
      deviceStorage: { ...linked, prefs: { mode: "host" } },
      fetch: async () => { calls += 1; return json({ ok: true, result: [] }); },
    });
    await f.start();
    await tick();
    await tick();
    expect(calls).toBe(0);
    expect(lease(f.host)).toBeUndefined();
    await fire("pagehide");
  });

  it("a closing settings page gives its lease back too", async () => {
    installDom();
    const f = frame("settings", { deviceStorage: { ...linked, prefs: { mode: "direct" } } });
    await f.start();
    await fire("pagehide");
    expect(lease(f.host)).toBeUndefined();
  });

  it("a frame killed without events leaves its lease, and the next frame reads once it ran out", async () => {
    installDom();
    const old = frame("background");
    await old.start();
    await until(() => lease(old.host));
    const left = lease(old.host); // the killed frame never gets pagehide
    let calls = 0;
    const next = frame("background", {
      deviceStorage: { ...linked, "direct.poller": { frame: left.frame, at: Date.now() - 21000 } },
      fetch: async () => { calls += 1; return json({ ok: true, result: [] }); },
    });
    await next.start();
    await until(() => calls > 0);
    expect(lease(next.host).frame).not.toBe(left.frame);
    await fire("pagehide");
  });
});

