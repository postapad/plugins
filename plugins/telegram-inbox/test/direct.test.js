import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startFakePlugin } from "@postapad/plugin-api/testing";
import { DirectController, LEASE_MS } from "../src/direct.js";
import { makeT } from "../src/i18n.js";
import { replyLanguage } from "../src/replies.js";
import { corpus, manifest } from "./helpers.js";

const SHOP = "01KD0000000000000000000001";
const TOKEN = "123456:ABCdefGHIjklMNOpqrsTUVwxyz0123456789";
const BOT = { id: 42, username: "mybot" };
const OWNER = { id: 7, first_name: "Ada", username: "ada", language_code: "en" };
const jsonRes = (status, body) => ({ status, headers: { "content-type": "application/json" }, body: new TextEncoder().encode(JSON.stringify(body)) });

/** A fake Telegram Bot API behind the fake host's fetch. Nothing here touches the network. */
class FakeTelegram {
  constructor() {
    this.token = TOKEN;
    this.updates = [];
    this.calls = [];      // { method, params, url }
    this.sent = [];
    this.webhook = "";
    this.next = [];       // scripted answers for getUpdates, used first
    this.n = 0;
    this.sendFails = 0;
  }
  add(message, extra = {}) { this.n += 1; this.updates.push({ update_id: 100 + this.n, message: { message_id: 500 + this.n, date: 1766000000, chat: { id: 7, type: "private" }, from: OWNER, ...message }, ...extra }); return this.updates.at(-1); }
  async fetch(req) {
    const m = /^https:\/\/api\.telegram\.org\/bot([^/]+)\/([A-Za-z]+)$/.exec(req.url);
    this.calls.push({ url: req.url, headers: req.headers, method: m?.[2], params: req.body ? JSON.parse(req.body) : {} });
    if (!m) return jsonRes(404, { ok: false, error_code: 404 });
    const params = this.calls.at(-1).params;
    if (m[1] !== this.token) return jsonRes(401, { ok: false, error_code: 401, description: "Unauthorized" });
    switch (m[2]) {
      case "getMe": return jsonRes(200, { ok: true, result: { id: BOT.id, is_bot: true, username: BOT.username } });
      case "getWebhookInfo": return jsonRes(200, { ok: true, result: { url: this.webhook } });
      case "deleteWebhook": this.webhook = ""; return jsonRes(200, { ok: true, result: true });
      case "sendMessage":
        if (this.sendFails > 0) { this.sendFails -= 1; return jsonRes(500, { ok: false, error_code: 500 }); }
        this.sent.push(params);
        return jsonRes(200, { ok: true, result: { message_id: 9000 + this.sent.length, text: params.text } });
      case "getUpdates": {
        if (this.next.length) {
          const n = this.next.shift();
          if (typeof n !== "function") return n;
          const early = await n(); // a hook may answer itself, or just run while Telegram "answers"
          if (early) return early;
        }
        if (this.webhook) return jsonRes(409, { ok: false, error_code: 409 });
        if (Number.isInteger(params.offset)) this.updates = this.updates.filter((u) => u.update_id >= params.offset);
        return jsonRes(200, { ok: true, result: this.updates.slice(0, params.limit ?? 100) });
      }
      default: return jsonRes(404, { ok: false, error_code: 404 });
    }
  }
}

async function setup({ tg = new FakeTelegram(), storage, ...opts } = {}) {
  const { host, client } = await startFakePlugin({
    manifest: manifest(), notes: corpus.notes, groups: corpus.groups, deviceStorage: storage, fetch: (r) => tg.fetch(r), rateLimits: false, ...opts,
  });
  const ctl = new DirectController(client, { timers: false, sleep: async () => {}, locale: "en", random: () => 0.5 });
  await ctl.start();
  return { host, client, ctl, tg };
}

/** Connects the token, binds the owner with the shown code, and clears what the setup sent. */
async function linked(opts) {
  const s = await setup(opts);
  await s.ctl.connect(TOKEN);
  s.tg.add({ text: `/pair ${s.ctl.pairing.code}` });
  await s.ctl.pollOnce();
  s.tg.calls.length = 0;
  s.tg.sent.length = 0;
  return s;
}

describe("following another frame", () => {
  it("shows messages the background frame stored while this frame does not hold the lease, and tells the view once", async () => {
    const s = await linked();
    const bg = new DirectController(s.client, { timers: false, sleep: async () => {}, locale: "en", random: () => 0.5 });
    await bg.start();
    await s.ctl.releaseLease();
    s.tg.add({ text: "while the view was closed" });
    expect(await bg.pollOnce()).toBe("ok"); // the background frame holds the lease now
    expect(s.ctl.items).toEqual([]);
    expect(await s.ctl.pollOnce()).toBe("idle");
    let changes = 0;
    s.ctl.listeners.add(() => { changes += 1; });
    await s.ctl.followOthers();
    expect(s.ctl.items.map((i) => i.message.text)).toEqual(["while the view was closed"]);
    expect(changes).toBe(1);
    await s.ctl.followOthers();
    expect(changes).toBe(1); // nothing new: the view is not redrawn
  });
});

describe("token", () => {
  it("makes no request for a token of the wrong shape", async () => {
    const { ctl, tg } = await setup();
    for (const bad of ["", "abc", "123:short", "x23456:ABCdefGHIjklMNOpqrsTUVwxyz0123456789", "123456:ABCdefGHIjklMNOpqrsTUVwxyz0123456789 extra"]) {
      await ctl.connect(bad);
      expect(ctl.state).toBe("bad-token-shape");
    }
    expect(tg.calls).toEqual([]);
  });

  it("checks a good token with getMe, keeps it only under direct.token and shows no pairing before it is valid", async () => {
    const { host, ctl, tg } = await setup();
    await ctl.connect(`  ${TOKEN}\n`);
    expect(tg.calls.map((c) => c.method)).toEqual(["getMe", "getWebhookInfo"]);
    expect(ctl.state).toBe("pairing");
    const data = host.deviceData();
    expect(data["direct.token"]).toBe(TOKEN);
    expect(data["direct.bot"]).toEqual(BOT);
    for (const [k, v] of Object.entries(data)) if (k !== "direct.token") expect(JSON.stringify(v)).not.toContain(TOKEN);
    expect(Object.keys(data).join(" ")).not.toContain(TOKEN);
    expect(host.storageData?.() ? JSON.stringify(host.storageData()) : "").not.toContain(TOKEN);
  });

  it("rejects a token Telegram does not know with bad-token, and reports a denied origin as net-off", async () => {
    const tg = new FakeTelegram();
    tg.token = "999999:ZZZdefGHIjklMNOpqrsTUVwxyz0123456789";
    const { ctl, host } = await setup({ tg });
    await ctl.connect(TOKEN);
    expect(ctl.state).toBe("bad-token");
    expect(host.deviceData()["direct.token"]).toBeUndefined();
    const off = await setup({ grantedNet: [] });
    await off.ctl.connect(TOKEN);
    expect(off.ctl.state).toBe("net-off");
  });

  it("never lets the token reach UI text, errors, events, other origins or headers", async () => {
    const { ctl, tg, client } = await setup();
    const events = [];
    client.on("plugin.error", (e) => events.push(e));
    await ctl.connect(TOKEN);
    tg.add({ text: "hello" });
    await ctl.pollOnce();
    const seen = JSON.stringify([ctl.error, ctl.connectError, ctl.state, events, tg.calls.map((c) => [c.headers, c.params])]);
    expect(seen).not.toContain(TOKEN);
    const t = makeT("en");
    expect(t("tokenSaved", { bot: ctl.bot.username })).not.toContain(TOKEN);
    expect(tg.calls.every((c) => c.url.startsWith("https://api.telegram.org/bot"))).toBe(true);
    expect(tg.calls.every((c) => Object.keys(c.headers).join() === "Content-Type")).toBe(true);
  });
});

describe("pairing and the owner", () => {
  it("binds the sender of the right code, replies naming the device, and voids the code", async () => {
    const { ctl, tg, host } = await setup();
    await ctl.connect(TOKEN);
    expect(ctl.pairing.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    expect(ctl.pairing.expires - Date.now()).toBeLessThanOrEqual(600000);
    const code = ctl.pairing.code;
    tg.add({ text: "before linking" });
    tg.add({ text: `/pair ${code.slice(0, 4)}-${code.slice(4).toLowerCase()}` });
    await ctl.pollOnce();
    expect(ctl.state).toBe("linked");
    expect(ctl.owner).toMatchObject({ userId: 7, chatId: 7, name: "Ada", username: "ada" });
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0].text).toBe("Paired with “Postapad”.");
    expect(ctl.pairing).toBeNull();
    expect(host.deviceData()["direct.pairing"]).toBeUndefined();
    expect(ctl.items).toEqual([]); // the message before linking is dropped
  });

  it("counts wrong codes per Telegram user: five ignore that user, the code still works for others", async () => {
    const { ctl, tg } = await setup();
    await ctl.connect(TOKEN);
    for (let i = 0; i < 6; i++) tg.add({ text: "/pair AAAA-AAAA", from: { id: 66, first_name: "Eve" } });
    await ctl.pollOnce();
    expect(tg.sent.map((s) => s.text.slice(0, 9))).toEqual(["That code", "That code", "That code", "That code", "Make a ne"]);
    tg.add({ text: `/pair ${ctl.pairing.code}`, from: { id: 66, first_name: "Eve" } });
    await ctl.pollOnce();
    expect(ctl.owner).toBeNull(); // Eve is ignored until the code is renewed
    tg.add({ text: `/pair ${ctl.pairing.code}` });
    await ctl.pollOnce();
    expect(ctl.owner.userId).toBe(7);
  });

  it("does not accept an expired code", async () => {
    let now = Date.now();
    const { ctl, tg } = await setup();
    ctl.now = () => now;
    await ctl.connect(TOKEN);
    now += 11 * 60000;
    tg.add({ text: `/pair ${ctl.pairing.code}` });
    expect(ctl.eligible).toBe(false); // no code to wait for: the settings page asks for a new one
    await ctl.makeCode();
    expect(ctl.eligible).toBe(true);
  });

  it("drops foreign users, groups, edits and other update types without a reply, except /pair", async () => {
    const { ctl, tg } = await linked();
    tg.add({ text: "hi", from: { id: 8, first_name: "Eve" } });
    tg.add({ text: "hi", chat: { id: -5, type: "group" } });
    tg.updates.push({ update_id: 900, edited_message: { message_id: 1, chat: { id: 7, type: "private" }, from: OWNER, text: "edit" } });
    tg.updates.push({ update_id: 901, channel_post: { message_id: 2, chat: { id: 9, type: "channel" }, text: "x" } });
    tg.add({ text: "/help", from: { id: 8, first_name: "Eve" } });
    tg.add({ text: "/pair AAAA-AAAA", from: { id: 8, first_name: "Eve" } });
    await ctl.pollOnce();
    expect(ctl.items).toEqual([]);
    expect(tg.sent.map((s) => s.text)).toEqual(["This bot does not accept new users."]);
  });

  it("answers /start, /help, /unpair and non-text messages of the owner, and changes nothing", async () => {
    const { ctl, tg } = await linked();
    tg.add({ text: "/start" });
    tg.add({ text: "/unpair" });
    tg.add({ photo: [] });
    tg.add({ text: "/add Shopping" });
    await ctl.pollOnce();
    expect(tg.sent.map((s) => s.text.slice(0, 12))).toEqual(["Short usage:", "This bot is ", "Only text me", "Nothing to s"]);
    expect(ctl.owner).not.toBeNull();
  });
});

describe("updates", () => {
  it("sends getUpdates with timeout 15, limit 100, the stored offset and no allowed_updates", async () => {
    const { ctl, tg } = await linked();
    tg.add({ text: "one" });
    await ctl.pollOnce();
    await ctl.pollOnce();
    const polls = tg.calls.filter((c) => c.method === "getUpdates");
    expect(polls[0].params).toEqual({ limit: 100, timeout: 15, offset: 102 });
    expect(polls[1].params.offset).toBe(tg.updates.at(-1)?.update_id ?? 103);
    expect(Object.keys(polls[0].params)).not.toContain("allowed_updates");
  });

  it("places a message with a clear target through a keyed write and replies with the target line", async () => {
    const { ctl, tg, host } = await linked();
    const u = tg.add({ text: "/add Shopping\nmilk" });
    await ctl.pollOnce();
    expect(host.appended).toEqual([{ noteId: SHOP, text: "milk" }]);
    expect(ctl.placements[0]).toMatchObject({ id: `tg:42:7:${u.message.message_id}`, note: SHOP });
    expect(ctl.items).toEqual([]);
    expect(host.deviceData()["direct.offset"]).toBe(u.update_id + 1);
    const r = tg.sent[0];
    expect(r.text).toBe("Saved. It will go to:\n/add Shopping");
    expect(r.entities).toEqual([{ type: "code", offset: 22, length: 13 }]);
    expect(r.reply_parameters).toEqual({ message_id: u.message.message_id, allow_sending_without_reply: true });
    expect(Object.keys(r)).not.toContain("parse_mode");
    expect(Object.values(ctl.replies)[0]).toMatchObject({ message: `tg:42:7:${u.message.message_id}`, note: SHOP });
  });

  it("measures the code entity in UTF-16 units and answers in Korean to a Korean sender", async () => {
    const { ctl, tg } = await linked();
    tg.add({ text: "/add 주간 회의 😀\nx", from: { ...OWNER, language_code: "ko-KR" } });
    await ctl.pollOnce();
    const r = tg.sent[0];
    const e = r.entities[0];
    expect(r.text.slice(e.offset, e.offset + e.length)).toBe("/add 주간 회의 😀");
    expect(r.text.startsWith("저장했습니다.")).toBe(true);
    expect(replyLanguage("fr", "ko")).toBe("ko");
    expect(replyLanguage("fr", "en")).toBe("en");
  });

  it("keeps a message without a clear target as a waiting entry and places it later with the same key", async () => {
    const { ctl, tg, host } = await linked();
    const u = tg.add({ text: "just a thought" });
    await ctl.pollOnce();
    const id = `tg:42:7:${u.message.message_id}`;
    expect(ctl.items.map((i) => i.id)).toEqual([id]);
    expect(host.deviceData()[`direct.msg.${id}`].text).toBe("just a thought");
    expect(tg.sent[0].text).toBe("Saved to your inbox.");
    await ctl.choose(id, ctl.items[0].options[0].key);
    expect(ctl.items).toEqual([]);
    expect(host.deviceData()[`direct.msg.${id}`]).toBeUndefined();
    expect(ctl.placements.some((p) => p.id === id && p.note)).toBe(true);
    expect(Object.values(ctl.replies)[0].note).toBeTruthy();
  });

  it("records a discard in placements and skips a replayed update", async () => {
    const { ctl, tg, host } = await linked();
    const u = tg.add({ text: "junk" });
    await ctl.pollOnce();
    const id = `tg:42:7:${u.message.message_id}`;
    await ctl.discard(id);
    expect(ctl.placements.find((p) => p.id === id).note).toBeNull();
    tg.updates.push(u); // Telegram sends it again
    await ctl.pollOnce();
    expect(ctl.items).toEqual([]);
    expect(host.deviceData()[`direct.msg.${id}`]).toBeUndefined();
  });

  it("gives a reply to the bot's message the note it made, through the reply map", async () => {
    const { ctl, tg, host } = await linked();
    tg.add({ text: "/add Shopping\nmilk" });
    await ctl.pollOnce();
    const botMessage = Number(Object.keys(ctl.replies)[0]);
    tg.add({ text: "eggs", reply_to_message: { message_id: botMessage, from: { id: BOT.id, is_bot: true }, text: tg.sent[0].text, entities: tg.sent[0].entities } });
    await ctl.pollOnce();
    expect(host.appended.map((a) => a.text)).toEqual(["milk", "eggs"]);
  });

  it("does not let an automatic write failure lose the message", async () => {
    const { ctl, tg, host } = await linked({ readOnly: true });
    tg.add({ text: "/add Shopping\nmilk" });
    await ctl.pollOnce();
    expect(host.appended).toEqual([]);
    expect(ctl.items).toHaveLength(1);
  });
});

describe("crash safety", () => {
  for (const point of ["notes.append", "placed.", "direct.offset"]) {
    it(`loses nothing and duplicates nothing when the app stops before ${point.replace(/\.$/, "")}`, async () => {
      const s = await linked();
      s.tg.add({ text: "/add Shopping\nmilk" });
      s.tg.add({ text: "second thought" });
      const real = s.client.call.bind(s.client);
      let armed = true;
      s.client.call = async (method, params) => {
        const hit = armed && (point === "notes.append" ? method === "notes.append" : method === "storage.set" && params.key.startsWith(point));
        if (hit) { armed = false; throw Object.assign(new Error("crash"), { code: "crash" }); }
        return real(method, params);
      };
      expect(await s.ctl.pollOnce()).toBe("failed");
      s.client.call = real;
      await real("storage.delete", { key: "direct.poller", scope: "device" }); // the stopped frame's lease; a real one runs out after 20 s
      // A fresh frame reads the same device storage and Telegram sends the same updates again.
      const again = new DirectController(s.client, { timers: false, sleep: async () => {}, locale: "en" });
      await again.start();
      await again.pollOnce();
      await again.pollOnce();
      expect(s.host.appended).toEqual([{ noteId: SHOP, text: "milk" }]);
      expect(again.items.map((i) => i.message.text)).toEqual(["second thought"]);
      expect(s.tg.updates).toEqual([]);
    });
  }

  it("stores the offset only after the entries of the answer are written", async () => {
    const s = await linked();
    s.tg.add({ text: "a" });
    s.tg.add({ text: "b" });
    const order = [];
    const real = s.client.call.bind(s.client);
    s.client.call = async (m, p) => { if (m === "storage.set") order.push(p.key.startsWith("direct.msg.") ? "msg" : p.key); return real(m, p); };
    await s.ctl.pollOnce();
    expect(order.filter((k) => k === "msg" || k === "direct.offset")).toEqual(["msg", "msg", "direct.offset"]);
  });
});

describe("one reader per bot", () => {
  it("shows conflict after a 409 without a webhook and stops polling until the user tries again", async () => {
    const { ctl, tg } = await linked();
    tg.next.push(jsonRes(409, { ok: false, error_code: 409 }));
    expect(await ctl.pollOnce()).toBe("halted");
    expect(ctl.state).toBe("conflict");
    expect(tg.calls.map((c) => c.method)).toEqual(["getUpdates", "getWebhookInfo"]);
    tg.calls.length = 0;
    expect(await ctl.pollOnce()).toBe("idle");
    expect(tg.calls).toEqual([]);
    await ctl.retry();
    expect(await ctl.pollOnce()).toBe("ok");
  });

  it("shows webhook after a 409 with a webhook, and removes it only through removeWebhook", async () => {
    const { ctl, tg } = await linked();
    tg.webhook = "https://host.example/hook";
    await ctl.pollOnce();
    expect(ctl.state).toBe("webhook");
    expect(tg.calls.some((c) => c.method === "deleteWebhook")).toBe(false);
    await ctl.removeWebhook();
    expect(tg.calls.find((c) => c.method === "deleteWebhook").params).toEqual({ drop_pending_updates: false });
    expect(ctl.state).toBe("linked");
  });

  it("finds a webhook right after the token check", async () => {
    const tg = new FakeTelegram();
    tg.webhook = "https://host.example/hook";
    const { ctl } = await setup({ tg });
    await ctl.connect(TOKEN);
    expect(ctl.state).toBe("webhook");
  });

  it("lets only one frame of the app read, and does not show conflict for the other", async () => {
    const { ctl, tg, client } = await linked();
    const other = new DirectController(client, { timers: false, sleep: async () => {}, locale: "en" });
    await other.start();
    expect(await ctl.pollOnce()).toBe("ok");
    expect(await other.pollOnce()).toBe("idle");
    // Another frame takes over during the long poll: Telegram ends ours with 409, and it yields quietly.
    tg.next.push(async () => { await client.call("storage.set", { key: "direct.poller", value: { frame: "someone-else", at: Date.now() }, scope: "device" }); return jsonRes(409, { ok: false, error_code: 409 }); });
    expect(await ctl.pollOnce()).toBe("idle");
    expect(ctl.state).toBe("linked");
    // A lease nobody renewed runs out.
    await client.call("storage.set", { key: "direct.poller", value: { frame: "gone", at: Date.now() - 21000 }, scope: "device" });
    expect(await other.pollOnce()).toBe("ok");
  });
});

describe("the lease after a frame dies without events", () => {
  const mk = (client, clock, extra = {}) => {
    const c = new DirectController(client, { timers: false, sleep: async () => {}, locale: "en", random: () => 0.5, ...extra });
    c.now = () => clock.t;
    return c;
  };

  it("a second instance reads within the lease time after the first was killed, not before", async () => {
    const { client, ctl } = await linked();
    await ctl.releaseLease();
    const clock = { t: Date.now() };
    const first = mk(client, clock); await first.start();
    expect(await first.pollOnce()).toBe("ok");
    // killed: no dispose, no release. The lease stays in storage.
    const second = mk(client, clock); await second.start();
    clock.t += LEASE_MS - 1000;
    expect(await second.pollOnce()).toBe("idle");
    clock.t += 2000;
    expect(await second.pollOnce()).toBe("ok");
    expect(LEASE_MS).toBeLessThanOrEqual(20000);
  });

  it("two live instances never poll at once", async () => {
    const { client, tg, ctl } = await linked();
    await ctl.releaseLease();
    const clock = { t: Date.now() };
    const a = mk(client, clock); await a.start();
    const b = mk(client, clock); await b.start();
    let release, started = 0;
    tg.next.push(async () => { started += 1; await new Promise((r) => { release = r; }); });
    const first = a.pollOnce();
    await new Promise((r) => setTimeout(r, 10)); // a is inside its long poll
    expect(await b.pollOnce()).toBe("idle");
    clock.t += LEASE_MS - 1000; // still within the lease: b stays out
    expect(await b.pollOnce()).toBe("idle");
    release();
    expect(await first).toBe("ok");
    expect(started).toBe(1);
  });

  it("renews the lease during a long poll, so a live holder is never taken over", async () => {
    const { client, tg, ctl } = await linked();
    await ctl.releaseLease();
    const clock = { t: Date.now() };
    let beat; const beats = [];
    const holder = mk(client, clock, { beatSleep: () => new Promise((r) => { beats.push(r); }) });
    await holder.start();
    const other = mk(client, clock); await other.start();
    let release;
    tg.next.push(async () => { await new Promise((r) => { release = r; }); });
    const polling = holder.pollOnce({ timeout: 15 });
    await new Promise((r) => setTimeout(r, 10));
    for (let i = 0; i < 4; i++) { // 4 x 5 s of waiting: far past the lease time
      clock.t += 5000;
      beat = beats.shift(); beat();
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(await other.pollOnce()).toBe("idle"); // 20 s in, the lease is still the holder's
    release();
    expect(await polling).toBe("ok");
  });

  it("a 409 under a foreign lease stays idle, and does not halt", async () => {
    const { ctl, tg, client } = await linked();
    tg.next.push(async () => { await client.call("storage.set", { key: "direct.poller", value: { frame: "old-frame", at: Date.now() }, scope: "device" }); return jsonRes(409, { ok: false, error_code: 409 }); });
    expect(await ctl.pollOnce()).toBe("idle");
    expect(ctl.state).toBe("linked");
  });
});

describe("failures", () => {
  it("waits retry_after from the body after a 429", async () => {
    const { ctl, tg } = await linked();
    tg.next.push(jsonRes(429, { ok: false, error_code: 429, parameters: { retry_after: 37 } }));
    expect(await ctl.pollOnce()).toBe("failed");
    expect(ctl.delay).toBe(37000);
    expect(ctl.state).toBe("offline");
    expect(await ctl.pollOnce()).toBe("ok");
    expect(ctl.state).toBe("linked");
  });

  it("backs off from 1 s doubling to 5 min with jitter on network errors, and resets after success", async () => {
    const { ctl, tg } = await linked();
    const delays = [];
    for (let i = 0; i < 12; i++) { tg.next.push(jsonRes(502, { ok: false, error_code: 502 })); await ctl.pollOnce(); delays.push(ctl.delay); }
    expect(delays.slice(0, 4)).toEqual([1000, 2000, 4000, 8000]);
    expect(Math.max(...delays)).toBe(300000);
    ctl.random = () => 1;
    expect(ctl.backoffMs()).toBe(360000);
    await ctl.pollOnce();
    expect(ctl.failures).toBe(0);
  });

  it("marks the token revoked after a 401 and stops", async () => {
    const { ctl, tg } = await linked();
    tg.token = "1:other";
    expect(await ctl.pollOnce()).toBe("halted");
    expect(ctl.state).toBe("revoked");
    expect(await ctl.pollOnce()).toBe("idle");
  });

  it("gives up a failing reply after three tries without blocking the offset", async () => {
    const { ctl, tg, host } = await linked();
    tg.sendFails = 5;
    const u = tg.add({ text: "x" });
    await ctl.pollOnce();
    expect(tg.calls.filter((c) => c.method === "sendMessage")).toHaveLength(3);
    expect(host.deviceData()["direct.offset"]).toBe(u.update_id + 1);
    expect(ctl.items).toHaveLength(1);
  });
});

describe("a full local inbox", () => {
  it("stops before the message that does not fit, keeps it at Telegram and replies once", async () => {
    const storage = {};
    for (let i = 0; i < 100; i++) {
      const id = `tg:42:7:${i}`;
      storage[`direct.msg.${id}`] = { v: 1, id, source: "telegram", received: `2026-12-1${i % 10}T00:00:00.000Z`, sent: "", lang: "", text: "w", command: { kind: "plain", body: "w" }, choice: null };
    }
    const { ctl, tg, host } = await linked({ storage });
    expect(ctl.full).toBe(true);
    tg.add({ text: "one more" });
    expect(await ctl.pollOnce()).toBe("idle"); // not reading while full
    expect(tg.updates.some((u) => u.message.text === "one more")).toBe(true);
    expect(tg.sent).toEqual([]);
    await ctl.discard("tg:42:7:0");
    expect(ctl.full).toBe(false);
    const overflow = tg.add({ text: "overflow" });
    await ctl.pollOnce();
    expect(ctl.items).toHaveLength(100);
    expect(ctl.full).toBe(true);
    expect(host.deviceData()["direct.offset"]).toBe(overflow.update_id); // the overflow message stays at Telegram
    await ctl.pollOnce();
    expect(await ctl.pollOnce()).toBe("idle");
    expect(tg.sent.filter((s) => s.text.startsWith("Your inbox is full"))).toHaveLength(1);
    expect(host.deviceData()["direct.offset"]).toBeGreaterThan(0);
  });

  it("treats a quota answer as full", async () => {
    const { ctl, tg } = await linked({ deviceQuota: 6000 });
    for (let i = 0; i < 20; i++) tg.add({ text: "x".repeat(400) });
    await ctl.pollOnce();
    expect(ctl.full).toBe(true);
    expect(tg.updates.length).toBeGreaterThan(0);
    expect(ctl.items.length).toBeGreaterThan(0);
  });
});

describe("switching", () => {
  it("removes the token and what belongs to it but keeps waiting messages and maps", async () => {
    const { ctl, tg, host } = await linked();
    tg.add({ text: "keep me" });
    await ctl.pollOnce();
    await ctl.removeToken();
    const data = host.deviceData();
    for (const k of ["direct.token", "direct.bot", "direct.owner", "direct.pairing", "direct.offset", "direct.poller"]) expect(data[k]).toBeUndefined();
    expect(Object.keys(data).some((k) => k.startsWith("direct.msg."))).toBe(true);
    expect(data["direct.replies"]).toBeDefined();
    expect(ctl.state).toBe("no-token");
  });

  it("unlinks the account and links again with a new code, keeping the token", async () => {
    const { ctl, tg } = await linked();
    await ctl.unlink();
    expect(ctl.state).toBe("pairing");
    await ctl.makeCode();
    tg.add({ text: `/pair ${ctl.pairing.code}`, from: { id: 9, first_name: "Bo" } });
    await ctl.pollOnce();
    expect(ctl.owner.userId).toBe(9);
  });

  it("makes no request to api.telegram.org in host mode (nothing in the host controller names it)", async () => {
    const { Controller } = await import("../src/controller.js");
    const { client, tg } = await (async () => { const s = await setup(); return { client: s.client, tg: s.tg }; })();
    const host = new Controller(client, { timers: false, sleep: async () => {} });
    await host.start();
    expect(tg.calls).toEqual([]);
  });
});

describe("two frames of the app", () => {
  /** A second frame on the same device storage and the same fake Telegram. */
  async function frame(s, opts = {}) {
    const f = new DirectController(s.client, { timers: false, sleep: async () => {}, locale: "en", ...opts });
    await f.start();
    return f;
  }
  const dropLease = (s) => s.client.call("storage.delete", { key: "direct.poller", scope: "device" });

  it("keeps the owner's messages when a stale frame takes over the lease after another frame linked", async () => {
    const s = await setup();
    await s.ctl.connect(TOKEN);                 // the settings frame shows a code
    const view = await frame(s);                // the Inbox view started before anyone linked
    s.tg.add({ text: `/pair ${s.ctl.pairing.code}` });
    expect(await view.pollOnce()).toBe("ok");   // the view holds the lease and links the owner
    expect(view.owner).not.toBeNull();
    expect(s.ctl.owner).toBeNull();             // the settings frame still holds the old picture
    s.tg.add({ text: "a note for later" });
    await view.dispose();                       // the view closes: its lease is released
    s.ctl.pairOnly = false;                     // even a frame that is allowed to read must see the owner first
    expect(await s.ctl.pollOnce()).toBe("ok");
    expect(s.ctl.state).toBe("linked");
    expect(s.ctl.items.map((i) => i.message.text)).toEqual(["a note for later"]);
  });

  it("does not read for a pairing-only frame once another frame linked, so nothing is confirmed and lost", async () => {
    const s = await setup();
    await s.ctl.connect(TOKEN);
    s.ctl.pairOnly = true;
    const view = await frame(s);
    s.tg.add({ text: `/pair ${s.ctl.pairing.code}` });
    await view.pollOnce();
    s.tg.add({ text: "keep me" });
    await view.dispose();
    expect(await s.ctl.pollOnce()).toBe("idle");
    const offsetBefore = s.host.deviceData()["direct.offset"];
    expect(s.tg.updates.some((u) => u.message.text === "keep me")).toBe(true);
    const next = await frame(s);
    await next.pollOnce();
    expect(next.items.map((i) => i.message.text)).toEqual(["keep me"]);
    expect(s.host.deviceData()["direct.offset"]).toBeGreaterThan(offsetBefore);
  });

  it("does not overwrite a newer code or its tries when a stale frame handles a wrong /pair", async () => {
    const s = await setup();
    await s.ctl.connect(TOKEN);
    const other = await frame(s);
    await s.ctl.makeCode();
    const fresh = s.ctl.pairing.code;
    s.tg.add({ text: "/pair AAAA-AAAA" });
    await other.pollOnce();
    expect((await s.client.call("storage.get", { key: "direct.pairing", scope: "device" })).value.code).toBe(fresh);
  });

  it("stops processing, without moving the offset, when the token was removed while Telegram was answering", async () => {
    const s = await linked();
    s.tg.add({ text: "x" });
    const other = await frame(s);
    s.tg.next.push(() => other.removeToken());
    await s.ctl.pollOnce();
    expect(s.ctl.items).toEqual([]);
    expect(s.host.deviceData()["direct.offset"]).toBeUndefined();
    expect(s.tg.updates.some((u) => u.message.text === "x")).toBe(true);
  });

  it("keeps the placements of both frames when each discards a different message", async () => {
    const s = await linked();
    const a = s.tg.add({ text: "one" });
    const b = s.tg.add({ text: "two" });
    await s.ctl.pollOnce();
    await dropLease(s);
    const other = await frame(s);
    const idA = `tg:42:7:${a.message.message_id}`;
    const idB = `tg:42:7:${b.message.message_id}`;
    await s.ctl.discard(idA);
    await other.discard(idB);
    const data = s.host.deviceData();
    expect(data[`placed.${idA}`]).toBeDefined();
    expect(data[`placed.${idB}`]).toBeDefined();
    // Telegram sends both again (an older offset): neither comes back.
    s.tg.updates.push(a, b);
    s.tg.updates.sort((x, y) => x.update_id - y.update_id);
    await s.client.call("storage.set", { key: "direct.offset", value: a.update_id, scope: "device" });
    const third = await frame(s);
    await third.pollOnce();
    expect(third.items).toEqual([]);
    expect(Object.keys(s.host.deviceData()).filter((k) => k.startsWith("direct.msg."))).toEqual([]);
  });

  it("moves an old single placements array to one key per record", async () => {
    const id = "tg:42:7:600";
    const s = await setup({ storage: { placements: [{ id, note: null, at: Date.now() }, { id: "01KE0000000000000000000009", note: SHOP, at: Date.now() }] } });
    const data = s.host.deviceData();
    expect(data.placements).toBeUndefined();
    expect(data[`placed.${id}`]).toMatchObject({ note: null });
    expect(data["placed.01KE0000000000000000000009"].note).toBe(SHOP);
  });

  it("deletes direct.poller with the token even when another frame holds it", async () => {
    const s = await linked();
    await s.client.call("storage.set", { key: "direct.poller", value: { frame: "other", at: Date.now() }, scope: "device" });
    await s.ctl.removeToken();
    expect(s.host.deviceData()["direct.poller"]).toBeUndefined();
  });
});

describe("storage errors in the loop", () => {
  it("fails the poll without moving the offset, and the loop and Try again keep working", async () => {
    const { ctl, tg, client, host } = await linked();
    tg.add({ text: "keep" });
    const real = client.call.bind(client);
    let broken = 1;
    client.call = async (m, p) => { if (broken > 0 && m === "storage.get") { broken -= 1; throw Object.assign(new Error("x"), { code: "unavailable" }); } return real(m, p); };
    const before = host.deviceData()["direct.offset"];
    expect(await ctl.pollOnce()).toBe("failed");
    expect(host.deviceData()["direct.offset"]).toBe(before);
    expect(ctl.running).toBe(false);
    // run() survives an error and ends cleanly when stopped
    broken = 1;
    let rounds = 0;
    ctl.sleep = async () => { rounds += 1; if (rounds >= 2) ctl.running = false; };
    await ctl.run();
    expect(ctl.running).toBe(false);
    expect(ctl.items.map((i) => i.message.text)).toEqual(["keep"]);
  });
});

describe("update cases (direct-updates.json)", () => {
  const cases = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "direct-updates.json"), "utf8"));
  const people = { owner: OWNER, stranger: { id: 8, first_name: "Eve", language_code: "en" } };
  for (const c of cases.cases) {
    it(c.id, async () => {
      const s = c.state.owner === false ? await setup() : await linked();
      if (c.state.owner === false) await s.ctl.connect(TOKEN);
      if (c.state.autoPlace === false) await s.ctl.setPrefs({ autoPlace: false });
      s.tg.calls.length = 0;
      s.tg.sent.length = 0;
      let last = 0;
      for (const u of c.updates) {
        const body = { text: u.text, from: people[u.from ?? "owner"], chat: { id: u.chat === "group" ? -5 : 7, type: u.chat ?? "private" } };
        if (u.noText) delete body.text;
        last = (u.edited ? s.tg.updates.push({ update_id: 700 + s.tg.n++, edited_message: { message_id: 1, ...body, date: 1 } }) && 0 : s.tg.add(body).update_id) || last;
      }
      await s.ctl.pollOnce();
      expect(s.tg.sent.map((r) => r.text)).toEqual(c.expect.replies);
      expect(s.host.appended.map((a) => a.text)).toEqual(c.expect.appended);
      expect(s.ctl.items.map((i) => i.message.text)).toEqual(c.expect.waiting);
      if (c.expect.confirmed) expect(s.host.deviceData()["direct.offset"]).toBe(last + 1);
    });
  }
});

describe("history of processed messages (direct mode)", () => {
  it("records auto-placed, placed-later and discarded messages and survives deleting an entry without a replay", async () => {
    const { ctl, tg, host } = await linked();
    const a = tg.add({ text: "/add Shopping\nmilk" });
    const b = tg.add({ text: "junk" });
    await ctl.pollOnce();
    const idA = `tg:42:7:${a.message.message_id}`;
    const idB = `tg:42:7:${b.message.message_id}`;
    await ctl.discard(idB);
    const data = host.deviceData();
    expect(data[`history.${idA}`]).toMatchObject({ kind: "append", note: SHOP, from: "Ada" });
    expect(data[`history.${idB}`]).toMatchObject({ kind: "discarded", note: null });
    await ctl.deleteHistory(idA);
    await ctl.deleteHistory(idB);
    expect(ctl.history).toEqual([]);
    // Telegram sends both again: nothing is placed, nothing waits, no history comes back.
    tg.updates.push(a, b);
    await ctl.pollOnce();
    expect(host.appended).toHaveLength(1);
    expect(ctl.items).toEqual([]);
    expect(ctl.history).toEqual([]);
  });

  it("keeps only the newest entries when over the cap, and a refresh sets fetching", async () => {
    const { ctl, tg, host } = await linked();
    const { HISTORY_MAX } = await import("../src/controller.js");
    for (let i = 0; i < HISTORY_MAX + 3; i++) { tg.add({ text: `x${i}` }); }
    await ctl.pollOnce();
    for (const it of [...ctl.items]) await ctl.discard(it.id);
    expect(ctl.history.length).toBeLessThanOrEqual(HISTORY_MAX);
    expect(Object.keys(host.deviceData()).filter((k) => k.startsWith("history.")).length).toBe(ctl.history.length);
    const seen = [];
    ctl.onChange(() => seen.push(ctl.fetching));
    await ctl.refresh();
    expect(seen[0]).toBe(true);
    expect(ctl.fetching).toBe(false);
  });
});

describe("long poll and refresh", () => {
  const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it("calls the idle long-poll wait listening, not fetching, and keeps Refresh usable", async () => {
    const { ctl, tg } = await linked();
    const g = gate();
    tg.next.push(async () => { await g.p; });
    const poll = ctl.pollOnce();
    await tick();
    expect(ctl.listening).toBe(true);
    expect(ctl.fetching).toBe(false);
    g.open();
    await poll;
    expect(ctl.listening).toBe(false);
    expect(ctl.fetching).toBe(false);
  });

  it("shows fetching while a batch is processed", async () => {
    const { ctl, tg } = await linked();
    tg.add({ text: "hello" });
    const seen = [];
    ctl.onChange(() => seen.push([ctl.listening, ctl.fetching]));
    await ctl.pollOnce();
    expect(seen).toContainEqual([false, true]);
    expect(ctl.items).toHaveLength(1);
  });

  it("Refresh waits for the poll on the way, never reads beside it, then checks at once", async () => {
    const { ctl, tg } = await linked();
    const g = gate();
    let inFlight = 0;
    let maxInFlight = 0;
    tg.next.push(async () => { inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight); await g.p; inFlight -= 1; });
    const poll = ctl.pollOnce();
    await tick();
    tg.add({ text: "arrived late" });
    const refresh = ctl.refresh();
    await tick();
    expect(ctl.fetching).toBe(true);
    expect(tg.calls.filter((c) => c.method === "getUpdates")).toHaveLength(1); // no second reader yet
    g.open();
    await poll;
    await refresh;
    const reads = tg.calls.filter((c) => c.method === "getUpdates");
    expect(reads).toHaveLength(2);
    expect(reads[1].params.timeout).toBe(0);
    expect(maxInFlight).toBe(1);
    expect(ctl.items.map((i) => i.message.text)).toEqual(["arrived late"]);
    expect(ctl.fetching).toBe(false);
  });
});
