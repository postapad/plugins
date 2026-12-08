// Anchor records, settings and the stamp / upgrade / export actions. `client` is the RPC client from shared/rpc.js
// (anything with call(method, params)); nothing here touches the DOM, and nothing runs until a method is called.
import { fromBase64, hexToBytes, normalizeCalendar, sanitizeCalendars, stampDigest, toBase64, upgradeProof } from "./ots.js";

export const KIND = "opentimestamps";
const MAX_RECORDS = 200;
const MAX_PROOF_BYTES = 40 * 1024; // base64 of this fits the host's 64 KiB anchor proof limit

export class Service {
  /** `net` is the origin list from the host's hello result; it is the only set of calendars that can be used. */
  constructor(client, net, now = () => Date.now()) {
    this.client = client;
    this.net = net;
    this.now = now;
  }

  async settings() {
    const { value } = await this.client.call("storage.get", { key: "settings" });
    const list = value && Array.isArray(value.calendars) ? sanitizeCalendars(value.calendars, this.net) : [];
    return { calendars: list.length ? list : sanitizeCalendars(this.net, this.net) };
  }

  /** Saves the calendars; entries outside the manifest allowlist are dropped. Returns what was kept and what was not. */
  async saveCalendars(list) {
    const kept = sanitizeCalendars(list, this.net);
    const rejected = list.filter((x) => typeof x === "string" && x.trim() && !kept.includes(normalizeCalendar(x)));
    if (!kept.length) throw new Error("no usable calendar");
    await this.client.call("storage.set", { key: "settings", value: { calendars: kept } });
    return { kept, rejected };
  }

  async records() {
    const { value } = await this.client.call("storage.get", { key: "anchors" });
    return Array.isArray(value) ? value : [];
  }

  async #saveRecords(list) {
    await this.client.call("storage.set", { key: "anchors", value: list.slice(0, MAX_RECORDS) });
  }

  async head() {
    const { head } = await this.client.call("ledger.head", {});
    return head;
  }

  #send = async (req) => {
    const res = await this.client.call("net.fetch", req);
    return { status: res.status, body: res.body };
  };

  /** Stamps the current ledger head with the configured calendars. The only call that sends a digest anywhere. */
  async stamp() {
    const head = await this.head();
    if (!head) throw Object.assign(new Error("ledger-off"), { code: "ledger-off" });
    const records = await this.records();
    const same = records.find((r) => r.seq === head.seq && r.hash === head.hash);
    if (same) return { record: same, existing: true, failed: [] };
    const { calendars } = await this.settings();
    const { ots, calendars: used, failed } = await stampDigest(hexToBytes(head.hash), calendars, this.#send);
    const record = {
      id: `${head.seq}-${head.hash.slice(0, 12)}`, seq: head.seq, hash: head.hash, calendars: used, time: this.now(),
      status: "pending", heights: [], upgradedAt: null, ots: toBase64(ots),
    };
    await this.#saveRecords([record, ...records]);
    // Best effort: also leave a copy with the app's own ledger bookkeeping when the proof is small enough.
    if (ots.length <= MAX_PROOF_BYTES) {
      try { await this.client.call("ledger.anchor", { seq: head.seq, hash: head.hash, kind: KIND, proof: record.ots }); } catch { /* optional */ }
    }
    return { record, existing: false, failed };
  }

  /** Asks the calendars for completed proofs; `id` limits it to one record. */
  async upgrade(id) {
    const records = await this.records();
    const out = { checked: 0, upgraded: 0, failed: [] };
    for (const r of records) {
      if (r.status === "complete" || (id && r.id !== id)) continue;
      out.checked++;
      const res = await upgradeProof(fromBase64(r.ots), this.net, this.#send);
      out.failed.push(...res.failed);
      if (res.upgraded) {
        r.ots = toBase64(res.ots);
        r.heights = res.heights;
        r.upgradedAt = this.now();
        r.status = res.pending === 0 ? "complete" : "pending";
        out.upgraded++;
      }
    }
    if (out.upgraded) await this.#saveRecords(records);
    return out;
  }

  async remove(id) {
    await this.#saveRecords((await this.records()).filter((r) => r.id !== id));
  }

  /** Files for the host's export dialog: one .ots per record (or per `ids`). */
  async exportFiles(ids) {
    return (await this.records())
      .filter((r) => !ids || ids.includes(r.id))
      .map((r) => ({ name: `postapad-ledger-${r.seq}-${r.hash.slice(0, 8)}.ots`, bytes: fromBase64(r.ots) }));
  }
}
