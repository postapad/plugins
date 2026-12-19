// Telegram inbox plugin entry. The host calls activate(port) with the plugin's MessagePort. One bundle serves these kinds of
// frames: the Inbox view, the settings page (API 1.2) and the hidden background frame (Direct mode polling while no view is open, and the "Fetch now" command).
import { connect } from "../../../shared/rpc.js";

import { forwardable } from "./dom.js";
import { makeT } from "./i18n.js";
import { fetchOnce, Session } from "./session.js";
import { mountSettings } from "./settings.js";
import { applyStyles, applyTheme } from "./styles.js";
import { mount } from "./view.js";

const API = "1.2";
const DEVICE_NAME = "Postapad";

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello(API);
  const t = makeT(hello.locale);
  const opts = { locale: hello.locale, deviceName: DEVICE_NAME };
  const kind = hello.surface.kind;

  if (kind !== "view" && kind !== "settings") {
    // The hidden frame the host keeps running (contributes.background): in Direct mode it reads Telegram while no Inbox view
    // is open, and gives the poller lease back when it goes away. In Bot host mode it only answers "Fetch now".
    const background = kind === "background" ? new Session(client, { ...opts, directOnly: true }) : null;
    if (background) {
      let closing = null;
      window.addEventListener("pagehide", () => (closing ??= Promise.resolve(background.close()).catch(() => {})));
    }
    client.handle("command.run", async ({ id }) => {
      if (id !== "telegram-inbox.fetch") return {};
      if (background?.ctl) await background.ctl.refresh();
      else await fetchOnce(client, opts);
      return {};
    });
    await background?.init();
    return;
  }

  applyStyles(document);
  applyTheme(document, hello.theme);
  client.on("theme", (theme) => applyTheme(document, theme));
  client.on("locale", ({ locale }) => { document.documentElement.lang = locale; });
  document.documentElement.lang = hello.locale;
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    const k = forwardable(e);
    if (k) client.emit("keys.forward", k);
  });

  // When the frame closes (an update, a restart, the user closing the view) hand the poller lease back at once, so the
  // next frame reads Telegram right away instead of waiting for the lease to run out. Ack and dedupe records stay as they are.
  let closer = null;
  let closing = null;
  const release = () => { closing ??= Promise.resolve(closer?.()).catch(() => {}); return closing; };
  window.addEventListener("pagehide", release);

  if (kind === "settings") {
    const page = await mountSettings({ client, t, ...opts });
    closer = page.close;
    return;
  }
  const session = new Session(client, opts);
  closer = () => session.close();
  mount(session, { t, client, locale: hello.locale });
  client.handle("command.run", async ({ id }) => {
    if (id === "telegram-inbox.fetch") await session.ctl?.refresh();
    return {};
  });
  await session.init();
}
