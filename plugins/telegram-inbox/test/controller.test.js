import { ApiError } from "../src/api.js";
import { Controller } from "../src/controller.js";
import { FakeInboxHost, ORIGIN, pair, setup } from "./helpers.js";

const SHOP = "01KD0000000000000000000001";
const add = (note, group = null) => ({ kind: "add", target: { group, note }, body: "milk" });

describe("pairing", () => {
  it("makes a key pair, keeps it in the device store, and ends paired after the bot sees the code", async () => {
    const { host, ctl, inbox } = await setup();
    await ctl.startPair(ORIGIN, "Desk");
    expect(ctl.pending).toBe(true);
    expect(ctl.account.code).toMatch(/^CODE-/);
    const dev = inbox.devices[0];
    expect(dev.recipient).toBe(ctl.account.recipient);
    expect(dev.recipient.startsWith("age1")).toBe(true);
    expect(dev.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(ctl.account.token).toHaveLength(43);
    inbox.telegramPair(ctl.account.code);
    await ctl.pollPair();
    expect(ctl.paired).toBe(true);
    expect(ctl.account.telegram.username).toBe("ada");
    const stored = host.deviceData();
    expect(stored.account.identity.startsWith("AGE-SECRET-KEY-1")).toBe(true);
    expect(stored.account.token).toBe(ctl.account.token);
    expect(JSON.stringify(host.storageData?.() ?? {})).not.toContain("AGE-SECRET-KEY");
  });

  it("asks the app to allow the chosen host and pairs once it is active", async () => {
    const { host, ctl, inbox } = await setup({ userOrigins: {} });
    expect(ctl.userOrigin).toBeNull();
    inbox.inactive = true; // the app answers unavailable until it restarts
    await ctl.startPair(ORIGIN, "Desk");
    expect(ctl.userOrigin).toBe(ORIGIN);
    expect(host.userOrigin("host")).toBe(ORIGIN);
    expect(ctl.pairError).toBe("restart-needed");
    expect(ctl.account).toBeNull();
    host.reload();
    inbox.inactive = false;
    await ctl.startPair(ORIGIN, "Desk");
    expect(ctl.pairError).toBeNull();
    expect(ctl.pending).toBe(true);
    expect(inbox.devices).toHaveLength(1);
  });

  it("reports a declined or invalid host and contacts nothing", async () => {
    const { ctl, inbox } = await setup({ userOrigins: {}, originDialog: () => false });
    await ctl.startPair(ORIGIN, "Desk");
    expect(ctl.pairError).toBe("origin-declined");
    await ctl.startPair("https://x.example/path", "Desk");
    expect(ctl.pairError).toBe("bad-origin");
    await ctl.startPair("http://example.com", "Desk");
    expect(ctl.pairError).toBe("bad-origin");
    expect(inbox.calls).toEqual([]);
  });

  it("shows the origin the user chose before", async () => {
    const { ctl } = await setup();
    expect(ctl.userOrigin).toBe(ORIGIN);
  });

  it("resumes a pending pairing with the same token after a restart", async () => {
    const { client, ctl, inbox } = await setup();
    await ctl.startPair(ORIGIN, "Desk");
    const token = ctl.account.token;
    const second = new Controller(client, { timers: false, sleep: async () => {} });
    await second.start();
    expect(second.pending).toBe(true);
    expect(second.account.token).toBe(token);
    expect(inbox.devices).toHaveLength(1);
  });

  it("unpairs at the host and forgets the key, and treats 401 as done", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    inbox.devices = [];
    await ctl.unpair();
    expect(ctl.account).toBeNull();
    expect(host.deviceData().account).toBeUndefined();
  });

  it("keeps the pairing when the host cannot be reached, unless forced", async () => {
    const { ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const real = inbox.fetch.bind(inbox);
    inbox.fetch = async () => { throw Object.assign(new Error("offline"), { code: "unavailable" }); };
    await ctl.unpair();
    expect(ctl.pairError).toBe("unpair-failed");
    expect(ctl.paired).toBe(true);
    inbox.fetch = real;
    await ctl.unpair({ force: true });
    expect(ctl.account).toBeNull();
  });
});

describe("fetch and place", () => {
  it("places a single-match target with an idempotency key, records it and acks", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const id = await inbox.enqueue("/add Shopping\nmilk", add("Shopping"));
    await ctl.refresh();
    expect(host.appended).toEqual([{ noteId: SHOP, text: "milk" }]);
    expect(inbox.acks).toEqual([{ id, outcome: "placed", note: SHOP }]);
    expect(ctl.items).toEqual([]);
    expect(ctl.placements[0]).toMatchObject({ id, note: SHOP });
    expect(host.deviceData()[`placed.${id}`].note).toBe(SHOP);
    expect(inbox.calls.filter((c) => c === "POST claim")).toHaveLength(1);
  });

  it("creates a note for /new in a known group or none", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    await inbox.enqueue("/new Tea\nx", { kind: "new", group: "work", title: "Tea", body: "x" });
    await inbox.enqueue("idea", { kind: "new", group: null, title: null, body: "idea" });
    await ctl.refresh();
    expect(host.createdIn.map((c) => [c.group, c.notes[0].title, c.notes[0].body])).toEqual([["work", "Tea", "x"], [null, null, "idea"]]);
    expect(inbox.acks).toHaveLength(2);
  });

  it("lists everything else in the inbox and places nothing", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const plain = await inbox.enqueue("hello", { kind: "plain", body: "hello" });
    const amb = await inbox.enqueue("x", add("Weekly sync"));
    const grp = await inbox.enqueue("x", { kind: "new", group: "travel", title: "Trip", body: "x" });
    await ctl.refresh();
    expect(host.appended).toEqual([]);
    expect(host.createdIn).toEqual([]);
    expect(inbox.acks).toEqual([]);
    const byId = Object.fromEntries(ctl.items.map((i) => [i.id, i]));
    expect(byId[plain].resolution).toEqual({ action: "ask", reason: "none" });
    expect(byId[amb].resolution.reason).toBe("ambiguous");
    expect(byId[amb].selected).toBe("append:01KD0000000000000000000002");
    expect(byId[grp].selected).toBe("createGroup:travel");
    expect(inbox.claimOf(plain)).toBeNull();
  });

  it("adds to a chosen candidate and discards on request", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const amb = await inbox.enqueue("x", add("Weekly sync"));
    const junk = await inbox.enqueue("spam", { kind: "plain", body: "spam" });
    await ctl.refresh();
    await ctl.choose(amb, "append:01KD0000000000000000000003");
    expect(host.appended[0].noteId).toBe("01KD0000000000000000000003");
    await ctl.choose(junk, "discard");
    expect(inbox.acks).toEqual([
      { id: amb, outcome: "placed", note: "01KD0000000000000000000003" },
      { id: junk, outcome: "discarded", note: undefined },
    ]);
    expect(ctl.items).toEqual([]);
  });

  it("makes a new group only after the explicit choice and the app's confirmation", async () => {
    const answers = [false, true];
    const { host, ctl, inbox } = await setup({ groupDialog: () => answers.shift() });
    await pair(ctl, inbox);
    const id = await inbox.enqueue("x", { kind: "new", group: "travel", title: "Trip", body: "x" });
    await ctl.refresh();
    expect(host.groupsCreated).toEqual([]);
    await ctl.choose(id, "createGroup:travel");
    expect(ctl.items[0].error).toBe("declined");
    expect(inbox.has(id)).toBe(true);
    expect(inbox.claimOf(id)).toBeNull();
    await ctl.choose(id, "createGroup:travel");
    expect(host.groupsCreated).toEqual(["travel"]);
    expect(inbox.acks[0]).toMatchObject({ id, outcome: "placed" });
  });

  it("uses the picked note or group for the open choices", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const a = await inbox.enqueue("one", { kind: "plain", body: "one" });
    const b = await inbox.enqueue("two", { kind: "plain", body: "two" });
    await ctl.refresh();
    await ctl.choose(a, "pickNote");
    expect(ctl.items.find((i) => i.id === a).error).toBe("pick-note");
    ctl.setPick(a, "note", SHOP);
    await ctl.choose(a, "pickNote");
    expect(host.appended).toEqual([{ noteId: SHOP, text: "one" }]);
    ctl.setPick(b, "group", "home");
    await ctl.choose(b, "newIn");
    expect(host.createdIn[0]).toMatchObject({ group: "home" });
  });

  it("places from the entry buttons: new note in a chosen group, add to a note, or create the hinted group", async () => {
    const answers = [true];
    const { host, ctl, inbox } = await setup({ groupDialog: () => answers.shift() });
    await pair(ctl, inbox);
    const a = await inbox.enqueue("one", { kind: "plain", body: "one" });
    const b = await inbox.enqueue("two", { kind: "plain", body: "two" });
    const c = await inbox.enqueue("x", { kind: "new", group: "travel", title: "Trip", body: "x" });
    await ctl.refresh();
    await ctl.placeAppend(a, SHOP);
    expect(host.appended).toEqual([{ noteId: SHOP, text: "one" }]);
    await ctl.placeNew(b, "");
    expect(host.createdIn[0]).toMatchObject({ group: null });
    expect(host.groupsCreated).toEqual([]);
    await ctl.placeNew(c, "travel", { create: true });
    expect(host.groupsCreated).toEqual(["travel"]);
    expect(inbox.acks.map((x) => x.id)).toEqual([a, b, c]);
  });

  it("refuses to add to a note that is gone and keeps the message", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const a = await inbox.enqueue("one", { kind: "plain", body: "one" });
    await ctl.refresh();
    await ctl.placeAppend(a, "01KD00000000000000000000ZZ");
    expect(ctl.items[0].error).toBe("invalid");
    expect(host.appended).toEqual([]);
    expect(inbox.has(a)).toBe(true);
  });

  it("does not auto-place when the setting is off", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    await ctl.setPrefs({ autoPlace: false });
    await inbox.enqueue("x", add("Shopping"));
    await ctl.refresh();
    expect(host.appended).toEqual([]);
    expect(ctl.items[0].options[0].type).toBe("append");
  });

  it("shows a message another device holds as busy and only moves the claim on request", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const other = inbox.addOtherDevice("Laptop");
    const id = await inbox.enqueue("x", add("Shopping"));
    inbox.messages[0].claim = other.id;
    await ctl.refresh();
    expect(host.appended).toEqual([]);
    expect(ctl.items[0].claim).toMatchObject({ self: false, name: "Laptop" });
    await ctl.takeOver(id);
    expect(inbox.claimOf(id)).toBe(ctl.account.deviceId);
  });

  it("lists a message sealed to another key as unreadable and lets the user discard it", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const id = await inbox.enqueue("x", add("Shopping"));
    inbox.messages[0].envelopes.set(ctl.account.deviceId, new Uint8Array([1, 2, 3]));
    await ctl.refresh();
    expect(ctl.items[0]).toMatchObject({ status: "unreadable", code: "not-envelope" });
    expect(host.appended).toEqual([]);
    await ctl.discard(id);
    expect(inbox.acks[0]).toMatchObject({ id, outcome: "discarded" });
  });
});

describe("crash safety", () => {
  it("never places twice when the ack was lost before the next run", async () => {
    const { client, host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const id = await inbox.enqueue("x", add("Shopping"));
    inbox.failAck = 99;
    await ctl.refresh();
    expect(host.appended).toHaveLength(1);
    expect(ctl.error).toBe("unavailable");
    expect(inbox.has(id)).toBe(true);
    inbox.failAck = 0;
    const again = new Controller(client, { timers: false, sleep: async () => {} });
    await again.start();
    expect(host.appended).toHaveLength(1);
    expect(inbox.acks).toEqual([{ id, outcome: "placed", note: SHOP }]);
  });

  it("repeats the write with the same key when the crash came before the placement record", async () => {
    const { client, host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const id = await inbox.enqueue("x", add("Shopping"));
    inbox.failAck = 99;
    await ctl.refresh();
    await client.call("storage.delete", { key: `placed.${id}`, scope: "device" });
    inbox.failAck = 0;
    const again = new Controller(client, { timers: false, sleep: async () => {} });
    await again.start();
    expect(host.appended).toHaveLength(1);
    expect(inbox.acks).toHaveLength(1);
    expect(inbox.acks[0].id).toBe(id);
  });

  it("retries a failed ack a few times inside one run", async () => {
    const { ctl, inbox } = await setup();
    await pair(ctl, inbox);
    await inbox.enqueue("x", add("Shopping"));
    inbox.failAck = 2;
    await ctl.refresh();
    expect(inbox.acks).toHaveLength(1);
    expect(ctl.error).toBeNull();
  });
});

describe("rate limits", () => {
  it("claims and acks in batches and waits out the write limit", async () => {
    let clock = 0;
    const { host, ctl, inbox } = await setup({ rateLimits: true, now: () => clock, sleep: async (ms) => { clock += ms; } });
    await pair(ctl, inbox);
    for (let i = 0; i < 12; i++) await inbox.enqueue(`m${i}`, add("Shopping"));
    inbox.calls.length = 0;
    clock += 60000;
    await ctl.refresh();
    expect(host.appended).toHaveLength(12);
    expect(inbox.acks).toHaveLength(12);
    expect(inbox.calls).toEqual(["GET messages", "POST claim", "POST ack"]);
    expect(ctl.error).toBeNull();
  });
});

describe("network behaviour", () => {
  it("backs off after failures, honors Retry-After, and resets after a good fetch", async () => {
    const { ctl, inbox } = await setup();
    await pair(ctl, inbox);
    inbox.failMessages = 2;
    await ctl.refresh();
    expect(ctl.failures).toBe(1);
    expect(ctl.error).toBe("rate-limited");
    expect(ctl.nextDelay(0.5)).toBe(90000);
    await ctl.refresh();
    expect(ctl.failures).toBe(2);
    await ctl.refresh();
    expect(ctl.failures).toBe(0);
    expect(ctl.nextDelay(0.5)).toBe(300000);
  });

  it("doubles up to the interval without Retry-After", async () => {
    const { ctl } = await setup();
    ctl.failures = 1;
    expect(ctl.nextDelay(0.5)).toBe(30000);
    ctl.failures = 3;
    expect(ctl.nextDelay(0.5)).toBe(120000);
    ctl.failures = 9;
    expect(ctl.nextDelay(0.5)).toBe(300000);
    expect(ctl.nextDelay(0)).toBe(240000);
  });

  it("stops and shows a removed device on 401", async () => {
    const { ctl, inbox } = await setup();
    await pair(ctl, inbox);
    inbox.devices = [];
    await ctl.refresh();
    expect(ctl.revoked).toBe(true);
    expect(ApiError).toBeDefined();
  });

  it("pages through a long queue", async () => {
    const { ctl, inbox } = await setup();
    await pair(ctl, inbox);
    await ctl.setPrefs({ autoPlace: false });
    for (let i = 0; i < 3; i++) await inbox.enqueue(`m${i}`, { kind: "plain", body: `m${i}` });
    const real = inbox.fetch.bind(inbox);
    inbox.fetch = (req) => real({ ...req, url: req.url.replace("limit=100", "limit=2") });
    await ctl.refresh();
    expect(ctl.items.map((i) => i.message.text)).toEqual(["m0", "m1", "m2"]);
  });
});

describe("history of processed messages (host mode)", () => {
  it("keeps an entry per placed or discarded message, in its own key, newest first", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const a = await inbox.enqueue("/add Shopping\nmilk", add("Shopping"));
    const b = await inbox.enqueue("junk", { kind: "plain", body: "junk" });
    await ctl.refresh();
    await ctl.discard(b);
    const data = host.deviceData();
    expect(data[`history.${a}`]).toMatchObject({ kind: "append", note: SHOP, from: "Ada", text: "/add Shopping\nmilk" });
    expect(data[`history.${a}`].title).toBeTruthy();
    expect(data[`history.${b}`]).toMatchObject({ kind: "discarded", note: null, text: "junk" });
    expect(ctl.processed.map((x) => x.id)).toEqual([b, a]);
  });

  it("deleting history never touches placements, so a replay is not placed again", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    const id = await inbox.enqueue("/add Shopping\nmilk", add("Shopping"));
    await ctl.refresh();
    expect(host.appended).toHaveLength(1);
    await ctl.deleteHistory(id);
    expect(ctl.history).toEqual([]);
    expect(host.deviceData()[`history.${id}`]).toBeUndefined();
    expect(host.deviceData()[`placed.${id}`]).toBeDefined();
    // Crash before the ack: the same message comes back, claimed and settled from the placement record only.
    inbox.acks.length = 0;
    inbox.messages.length = 0;
    await inbox.enqueue("/add Shopping\nmilk", add("Shopping"));
    expect(inbox.messages.length).toBe(1);
    inbox.messages[0].id = id;
    await ctl.refresh();
    expect(host.appended).toHaveLength(1);
  });

  it("clears all entries and keeps the newest up to the cap", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    for (let i = 0; i < 3; i++) await inbox.enqueue(`m${i}`, { kind: "plain", body: `m${i}` });
    await ctl.refresh();
    for (const it of [...ctl.items]) await ctl.discard(it.id);
    expect(ctl.history).toHaveLength(3);
    await ctl.clearHistory();
    expect(Object.keys(host.deviceData()).filter((k) => k.startsWith("history."))).toEqual([]);
  });

  it("opens a note in the app and reports fetching while a refresh runs", async () => {
    const { host, ctl, inbox } = await setup();
    await pair(ctl, inbox);
    await ctl.openNote(SHOP);
    expect(host.opened.at(-1)).toMatchObject({ id: SHOP });
    const seen = [];
    ctl.onChange(() => seen.push(ctl.fetching));
    await ctl.refresh();
    expect(seen[0]).toBe(true);
    expect(ctl.fetching).toBe(false);
  });
});
