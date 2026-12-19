// Which controller the Inbox view runs: Bot host or Direct, read from device storage. The settings page changes the mode or
// links an account from its own frame, so the view looks again every few seconds and swaps the controller when the setup changed.

import { Controller } from "./controller.js";
import { DirectController } from "./direct.js";

const WATCH_MS = 5000;

/** The mode and a signature of the setup that decides it. A device paired with a host and no stored mode stays on the host. */
export async function readSetup(client) {
  const get = async (key) => (await client.call("storage.get", { key, scope: "device" })).value ?? null;
  const prefs = await get("prefs");
  const account = await get("account");
  const token = await get("direct.token");
  const owner = await get("direct.owner");
  const chosen = prefs && typeof prefs === "object" ? prefs.mode : null;
  const mode = chosen === "direct" ? "direct" : chosen === "host" || account ? "host" : null;
  return { mode, sig: JSON.stringify([mode, account?.status ?? null, Boolean(token), owner?.userId ?? null]) };
}

export class Session {
  /** `directOnly`: the hidden background frame, which reads Telegram in Direct mode and does nothing in Bot host mode. */
  constructor(client, { locale, deviceName, directOnly = false }) {
    this.directOnly = directOnly;
    this.client = client;
    this.locale = locale;
    this.deviceName = deviceName;
    this.ctl = null;
    this.sig = null;
    this.swaps = new Set();
    this.timer = 0;
  }

  onSwap(fn) { this.swaps.add(fn); return () => this.swaps.delete(fn); }

  async init() {
    await this.swap();
    this.timer = setInterval(() => { if (document.visibilityState !== "hidden") this.check(); }, WATCH_MS);
  }

  async check() {
    try {
      const setup = await readSetup(this.client);
      if (setup.sig !== this.sig) await this.swap(setup);
    } catch { /* try again at the next tick */ }
  }

  /** The frame is going away: stop watching and release the poller lease so the next frame does not wait for it to run out. Safe to call twice. */
  async close() {
    clearInterval(this.timer);
    this.timer = 0;
    this.closed = true;
    const ctl = this.ctl;
    if (ctl) await ctl.dispose();
  }

  async swap(setup) {
    const next = setup ?? (await readSetup(this.client));
    if (this.closed) return;
    this.sig = next.sig;
    if (this.ctl) await this.ctl.dispose();
    this.ctl = null;
    if (this.directOnly && next.mode !== "direct") return;
    const ctl = next.mode === "direct"
      ? new DirectController(this.client, { deviceName: this.deviceName, locale: this.locale })
      : new Controller(this.client, { deviceName: this.deviceName });
    this.ctl = ctl;
    for (const fn of this.swaps) fn(ctl);
    await ctl.start({ loop: true });
  }
}

/** The hidden frame behind the "Fetch now" command: one fetch, then place what has a clear target. */
export async function fetchOnce(client, { locale, deviceName }) {
  const setup = await readSetup(client);
  if (setup.mode === "direct") { await new DirectController(client, { deviceName, locale }).startOnce(); return; }
  const ctl = new Controller(client, { deviceName });
  await ctl.start();
  ctl.dispose();
}
