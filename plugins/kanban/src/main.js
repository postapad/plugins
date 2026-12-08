// Kanban plugin entry. The host calls activate(port) with the plugin's MessagePort.
import { connect } from "../../../shared/rpc.js";

import { Controller, addBoard } from "./controller.js";
import { makeT } from "./i18n.js";
import { applyStyles, applyTheme } from "./styles.js";
import { mount } from "./view.js";

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello();
  const t = makeT(hello.locale);

  if (hello.surface.kind !== "view") {
    // A hidden frame only serves the "New board" command.
    client.handle("command.run", async ({ id }) => {
      if (id === "kanban.newBoard") await addBoard(client, t("newName", { n: 1 }));
      return {};
    });
    return;
  }

  applyStyles(document);
  applyTheme(document, hello.theme);
  client.on("theme", (theme) => applyTheme(document, theme));

  const ctl = new Controller(client);
  const ui = mount(ctl, { t, client });
  client.handle("command.run", async ({ id }) => {
    if (id === "kanban.newBoard") {
      await ctl.newBoard(t("newName", { n: ctl.boards.length + 1 }));
      ui.openSettings();
    }
    return {};
  });
  await ctl.start();
}
