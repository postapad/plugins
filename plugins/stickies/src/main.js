// Entry point: draws the sticky wall into the frame's document with createElement and adopted style sheets.
import { connect } from "../../../shared/rpc.js";
import { createController } from "./controller.js";
import { mount } from "./vnode.js";
import { CSS, SCHEMES } from "./styles.js";

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello();
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  document.documentElement.lang = hello.locale ?? "en";
  const meta = document.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width, initial-scale=1, viewport-fit=cover";
  document.head.append(meta);

  const root = document.createElement("div");
  document.body.append(root);

  const controller = createController(client, hello, {
    render: (node) => root.replaceChildren(mount(node, document)),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
    theme: (theme) => {
      const style = document.documentElement.style;
      for (const [name, value] of Object.entries(SCHEMES[theme?.scheme === "dark" ? "dark" : "light"])) style.setProperty(name, value);
      for (const [name, value] of Object.entries(theme?.tokens ?? {})) if (!name.startsWith("--wall-")) style.setProperty(name, value);
    },
  });
  await controller.start();
}
