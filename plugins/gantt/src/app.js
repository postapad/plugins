// Wires the host connection, the controller and the view together.
import { createController } from "./controller.js";
import { translator } from "./i18n.js";
import { createView } from "./view.js";

const MODIFIERS = ["Control", "Alt", "Shift", "Meta", "AltGraph", "CapsLock"];

/** Shortcuts the chart did not handle go to the app (docs/PLUGINS.md section 5.6); plain typing never does. */
export function forwardable(e) {
  if (e.isComposing || e.keyCode === 229 || e.key === "Process" || e.key === "Dead") return null;
  if (!e.key || e.key.length > 32 || !e.code || e.code.length > 32 || MODIFIERS.includes(e.key)) return null;
  const shortcut = e.ctrlKey || e.altKey || e.metaKey || e.key === "Escape" || /^F([1-9]|1[0-2])$/.test(e.key);
  if (!shortcut) return null;
  return { key: e.key, code: e.code, ctrlKey: !!e.ctrlKey, altKey: !!e.altKey, shiftKey: !!e.shiftKey, metaKey: !!e.metaKey };
}

const STATUS_TEXT = { stale: "stale", conflict: "conflict", "read-only": "readOnly", failed: "failed" };

export async function mountGantt({ client, hello, doc = document, now }) {
  let t = translator(hello.locale);
  let view = null;
  const controller = createController({
    client, now,
    onChange: () => view?.render(),
    onToast: (status) => view?.toast(t(STATUS_TEXT[status] ?? "failed")),
  });
  view = createView({
    doc, controller, t: (k, v) => t(k, v),
    openNote: (row) => { void client.call("ui.openNote", row.target === "note" ? { id: row.noteId } : { id: row.noteId, fp: row.target }).catch(() => {}); },
    forwardKey: (e) => { const k = forwardable(e); if (k) client.emit("keys.forward", k); },
  });
  const applyTheme = (theme) => {
    if (!theme) return;
    const root = doc.documentElement;
    root.style.colorScheme = theme.scheme;
    for (const [name, value] of Object.entries(theme.tokens ?? {})) if (/^--[\w-]+$/.test(name)) root.style.setProperty(name, value);
  };
  applyTheme(hello.theme);
  client.on("theme", applyTheme);
  client.on("locale", ({ locale }) => { t = translator(locale); view.render(); });
  client.on("visibility", ({ visible }) => { if (visible) view.render(); });
  view.render();
  await controller.start();
  return { controller, view, dispose() { controller.dispose(); view.dispose(); } };
}
