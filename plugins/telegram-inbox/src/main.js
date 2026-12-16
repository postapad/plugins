// Telegram inbox plugin entry. The host calls activate(port) with the plugin's MessagePort. One bundle serves three kinds of
// frames: the Inbox view, the settings page (API 1.2) and a hidden frame behind the "Fetch now" command.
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
    client.handle("command.run", async ({ id }) => {
      if (id === "telegram-inbox.fetch") await fetchOnce(client, opts);
      return {};
    });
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

  if (kind === "settings") {
    await mountSettings({ client, t, ...opts });
    return;
  }
  const session = new Session(client, opts);
  mount(session, { t, client, locale: hello.locale });
  client.handle("command.run", async ({ id }) => {
    if (id === "telegram-inbox.fetch") await session.ctl?.refresh();
    return {};
  });
  await session.init();
}
