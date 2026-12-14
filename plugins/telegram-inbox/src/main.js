// Telegram inbox plugin entry. The host calls activate(port) with the plugin's MessagePort.
import { connect } from "../../../shared/rpc.js";

import { Controller } from "./controller.js";
import { makeT } from "./i18n.js";
import { applyStyles, applyTheme } from "./styles.js";
import { mount } from "./view.js";

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello("1.1");
  const t = makeT(hello.locale);
  const ctl = new Controller(client, hello.net, { deviceName: "Postapad" });

  if (hello.surface.kind !== "view") {
    // A hidden frame only serves the "Fetch now" command: one fetch, then place what has a clear target.
    client.handle("command.run", async ({ id }) => {
      if (id === "telegram-inbox.fetch") {
        await ctl.start();
        ctl.dispose();
      }
      return {};
    });
    return;
  }

  applyStyles(document);
  applyTheme(document, hello.theme);
  client.on("theme", (theme) => applyTheme(document, theme));
  client.on("locale", ({ locale }) => { document.documentElement.lang = locale; });
  document.documentElement.lang = hello.locale;
  mount(ctl, { t, client, locale: hello.locale });
  client.handle("command.run", async ({ id }) => {
    if (id === "telegram-inbox.fetch") await ctl.refresh();
    return {};
  });
  await ctl.start();
}
