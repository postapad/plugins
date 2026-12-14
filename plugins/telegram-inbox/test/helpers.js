import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Encrypter } from "age-encryption";
import { startFakePlugin } from "@postapad/plugin-api/testing";
import { Controller } from "../src/controller.js";

const here = dirname(fileURLToPath(import.meta.url));
const HASH = `sha256-${"A".repeat(43)}=`;
export const ORIGIN = "http://localhost:8787";
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const corpus = JSON.parse(readFileSync(join(here, "fixtures", "hints.json"), "utf8"));

export function manifest() {
  const m = JSON.parse(readFileSync(join(here, "..", "manifest.json"), "utf8"));
  return { ...m, files: { "main.js": HASH, "assets/icon.svg": HASH } };
}

const json = (status, body, headers = {}) => ({
  status, headers: { "content-type": "application/json", ...headers }, body: new TextEncoder().encode(JSON.stringify(body)),
});
const err = (status, code, headers) => json(status, { error: { code } }, headers);

function ulidBytes(id) {
  let n = 0n;
  for (const c of id) n = (n << 5n) | BigInt(CROCKFORD.indexOf(c));
  const out = new Uint8Array(16);
  for (let i = 15; i >= 0; i--) { out[i] = Number(n & 255n); n >>= 8n; }
  return out;
}

async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A fake bot host speaking the inbox HTTP API v1: pairing, a sealed queue, claim, release, ack. */
export class FakeInboxHost {
  constructor() {
    this.devices = [];          // { id, name, recipient, tokenHash, paired, telegram }
    this.pending = new Map();   // code -> device
    this.messages = [];         // { id, seq, received, envelopes: Map<deviceId, bytes>, claim: deviceId | null }
    this.acks = [];             // { id, outcome, note }
    this.calls = [];
    this.failAck = 0;           // answer the next n acks with 503
    this.failMessages = 0;      // answer the next n message listings with 429 and Retry-After
    this.seq = 0;
    this.counter = 0;
  }

  /** What Telegram's /pair command does at the host. */
  telegramPair(code, telegram = { name: "Ada", username: "ada" }) {
    const d = this.pending.get(code);
    if (!d) return false;
    this.pending.delete(code);
    d.paired = true;
    d.telegram = telegram;
    return true;
  }

  /** A message of the sender, sealed to every paired device (or the ones named). */
  async enqueue(text, command, { to } = {}) {
    this.counter += 1;
    const id = `01KE${String(this.counter).padStart(22, "0")}`;
    const received = "2026-12-14T09:30:00Z";
    const plain = JSON.stringify({ v: 1, id, source: "telegram", received, sent: received, lang: "en", text, command });
    const envelopes = new Map();
    for (const d of this.devices.filter((x) => x.paired && !x.other && (!to || to.includes(x.id)))) {
      const e = new Encrypter();
      e.addRecipient(d.recipient);
      const age = await e.encrypt(new TextEncoder().encode(plain));
      const out = new Uint8Array(22 + age.length);
      out.set([0x50, 0x50, 0x49, 0x4e, 1, 0]);
      out.set(ulidBytes(id), 6);
      out.set(age, 22);
      envelopes.set(d.id, out);
    }
    this.seq += 1;
    const m = { id, seq: this.seq, received, envelopes, claim: null };
    this.messages.push(m);
    return id;
  }

  /** Another paired device of the same user (it never opens anything here). */
  addOtherDevice(name = "Laptop") {
    const d = { id: `other${this.devices.length}`, name, recipient: "age1other", tokenHash: "x", paired: true, other: true };
    this.devices.push(d);
    return d;
  }

  has(id) { return this.messages.some((m) => m.id === id); }
  claimOf(id) { return this.messages.find((m) => m.id === id)?.claim ?? null; }

  async fetch(req) {
    if (this.inactive) throw new Error("unavailable");
    const url = new URL(req.url);
    const path = url.pathname.replace("/v1/inbox/", "");
    const method = req.method ?? "GET";
    this.calls.push(`${method} ${path}`);
    const body = req.body ? JSON.parse(typeof req.body === "string" ? req.body : new TextDecoder().decode(req.body)) : {};
    if (url.origin !== ORIGIN) return err(400, "bad-request");
    if (path === "info") return json(200, { protocol: 1, bot: { username: "mybot" }, features: { live: false, ask: false, cache: false }, limits: {} });
    if (path === "pair" && method === "POST") {
      let d = this.devices.find((x) => x.tokenHash === body.tokenHash);
      if (!d) {
        d = { id: `dev${this.devices.length}`, name: body.deviceName, recipient: body.deviceKey, tokenHash: body.tokenHash, paired: false };
        this.devices.push(d);
        this.pending.set(`CODE-${String(this.devices.length).padStart(4, "0")}`, d);
      }
      const code = [...this.pending].find(([, v]) => v === d)?.[0];
      return json(201, { code, expires: "2026-12-14T09:40:00Z" });
    }
    const auth = req.headers?.Authorization ?? "";
    const hash = auth.startsWith("Bearer ") ? await sha256Hex(auth.slice(7)) : "";
    const dev = this.devices.find((d) => d.tokenHash === hash);
    if (!dev) return err(401, "unauthorized");
    if (path === "pair") {
      return dev.paired
        ? json(200, { status: "paired", device: { id: dev.id, name: dev.name }, telegram: dev.telegram })
        : json(200, { status: "pending", expires: "2026-12-14T09:40:00Z" });
    }
    if (path === "device" && method === "DELETE") {
      this.devices = this.devices.filter((d) => d !== dev);
      return json(204, {});
    }
    if (!dev.paired) return err(401, "unauthorized");
    if (path.startsWith("messages")) {
      if (this.failMessages > 0) { this.failMessages -= 1; return err(429, "rate-limited", { "retry-after": "90" }); }
      const after = Number(url.searchParams.get("after") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 50);
      const mine = this.messages.filter((m) => m.seq > after && m.envelopes.has(dev.id)).sort((a, b) => a.seq - b.seq);
      const page = mine.slice(0, limit);
      const item = (m) => ({
        id: m.id, seq: m.seq, received: m.received, expires: "2027-01-13T09:30:00Z", size: m.envelopes.get(dev.id).length,
        envelope: btoa(String.fromCharCode(...m.envelopes.get(dev.id))),
        claim: m.claim ? { device: m.claim, name: this.devices.find((d) => d.id === m.claim)?.name ?? "", self: m.claim === dev.id } : null,
        choice: null,
      });
      return json(200, { messages: page.map(item), more: mine.length > page.length, latest: this.seq });
    }
    if (path === "claim") {
      return json(200, { results: body.ids.map((id) => {
        const m = this.messages.find((x) => x.id === id && x.envelopes.has(dev.id));
        if (!m) return { id, status: "gone" };
        if (m.claim && m.claim !== dev.id && !body.force) return { id, status: "taken", by: { device: m.claim, name: this.devices.find((d) => d.id === m.claim)?.name } };
        m.claim = dev.id;
        return { id, status: "claimed" };
      }) });
    }
    if (path === "release") {
      return json(200, { results: body.ids.map((id) => {
        const m = this.messages.find((x) => x.id === id);
        if (!m) return { id, status: "gone" };
        if (m.claim !== dev.id) return { id, status: "not-claimed" };
        m.claim = null;
        return { id, status: "released" };
      }) });
    }
    if (path === "ack") {
      if (this.failAck > 0) { this.failAck -= 1; return err(503, "unavailable"); }
      return json(200, { results: body.acks.map((a) => {
        const m = this.messages.find((x) => x.id === a.id && x.envelopes.has(dev.id));
        if (!m) return { id: a.id, status: "gone" };
        if (m.claim && m.claim !== dev.id) return { id: a.id, status: "taken" };
        this.messages = this.messages.filter((x) => x !== m);
        this.acks.push({ id: a.id, outcome: a.outcome, note: a.note });
        return { id: a.id, status: "acked" };
      }) });
    }
    return err(404, "not-found");
  }
}

/** A fake plugin host with the plugin manifest, the corpus notes, a fake inbox and a controller. */
export async function setup({ notes = corpus.notes, groups = corpus.groups, groupDialog, deviceStorage, userOrigins = { host: ORIGIN }, originDialog = () => true, inbox = new FakeInboxHost(), rateLimits = false, now, ...ctlOpts } = {}) {
  const { host, client } = await startFakePlugin({
    manifest: manifest(), notes, groups, groupDialog, deviceStorage, userOrigins, originDialog, fetch: (req) => inbox.fetch(req), rateLimits, ...(now ? { now } : {}),
  });
  const ctl = new Controller(client, { timers: false, sleep: async () => {}, ...ctlOpts });
  await ctl.start();
  return { host, client, ctl, inbox };
}

/** Pairs the controller with the fake inbox host. */
export async function pair(ctl, inbox) {
  await ctl.startPair(ORIGIN, "Desk");
  inbox.telegramPair(ctl.account.code);
  await ctl.pollPair();
}
