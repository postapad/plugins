// State to node tree. Pure: all behaviour comes in through `actions`.
import { h } from "./vnode.js";
import { previewLines } from "./markdown.js";
import { COLORS, filterChoices, filterKey, shapeOf, stickyColors } from "./model.js";

export function filterLabel(t, f) {
  if (f.kind === "pinned") return t("pinned");
  if (f.kind === "all") return t("all");
  return t(f.kind, f.value);
}

function sticky(s, n, t, a) {
  const { bg, fg } = stickyColors(n.color, s.scheme);
  const preview = s.texts.get(n.id);
  const title = n.title.trim() || t("untitled");
  const press = a.press(n.id);
  return h(
    "div",
    {
      class: `sticky ${shapeOf(n.shape)}`,
      role: "button",
      tabindex: "0",
      "data-testid": "sticky",
      "data-note": n.id,
      "data-color": n.color ?? "yellow",
      "data-pinned": n.pinned ? "1" : "0",
      "aria-label": title,
      style: { "--sb-bg": bg, "--sb-fg": fg },
      onpointerdown: (e) => press.down(e.clientX, e.clientY),
      onpointermove: (e) => press.move(e.clientX, e.clientY),
      onpointerup: () => press.up(),
      onpointercancel: () => press.cancel(),
      onpointerleave: () => press.cancel(),
      oncontextmenu: (e) => {
        e.preventDefault();
        press.contextMenu();
      },
      onclick: () => {
        if (press.click()) a.open(n.id);
      },
      onkeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          a.open(n.id);
        } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          a.openSheet(n.id);
        }
      },
    },
    n.pinned ? h("span", { class: "pin", "aria-hidden": "true" }, "📌") : null,
    h("h2", {}, title),
    preview && preview.rev === n.rev ? previewLines(preview.text, n.title, n.shape === "circle" ? 3 : 6) : null,
  );
}

function sheet(s, n, t, a, visibleIds) {
  const i = visibleIds.indexOf(n.id);
  const { bg } = stickyColors(n.color, s.scheme);
  return [
    h("div", { class: "backdrop", "data-testid": "sheet-backdrop", onclick: () => a.closeSheet() }),
    h(
      "div",
      { class: "sheet", role: "dialog", "aria-modal": "true", "aria-label": n.title || t("untitled"), "data-testid": "sheet" },
      h("h3", {}, n.title.trim() || t("untitled")),
      h("button", { class: "act", type: "button", "data-testid": "act-open", onclick: () => a.open(n.id) }, t("open")),
      h("button", { class: "act", type: "button", "data-testid": "act-pin", onclick: () => a.togglePin(n.id) }, n.pinned ? t("unpin") : t("pin")),
      h("button", { class: "act", type: "button", "data-testid": "act-color", "aria-expanded": s.ui.colors ? "true" : "false", style: { "--sb-bg": bg }, onclick: () => a.toggleColors() }, t("color")),
      s.ui.colors
        ? h(
            "div",
            { class: "swatches", role: "group", "aria-label": t("color") },
            COLORS.map((c) =>
              h("button", {
                class: "swatch",
                type: "button",
                "data-testid": `color-${c}`,
                "aria-label": t("colors")[c],
                "aria-pressed": (n.color ?? "yellow") === c ? "true" : "false",
                style: { "--sb-bg": stickyColors(c, s.scheme).bg },
                onclick: () => a.setColor(n.id, c),
              }),
            ),
          )
        : null,
      h("button", { class: "act", type: "button", "data-testid": "act-earlier", disabled: i <= 0, onclick: () => a.move(n.id, -1) }, t("earlier")),
      h("button", { class: "act", type: "button", "data-testid": "act-later", disabled: i < 0 || i >= visibleIds.length - 1, onclick: () => a.move(n.id, 1) }, t("later")),
      h("button", { class: "act", type: "button", "data-testid": "act-close", onclick: () => a.closeSheet() }, t("close")),
    ),
  ];
}

export function view(s, t, a, wall) {
  const choices = filterChoices([...s.notes.values()]);
  const current = filterKey(s.prefs.filter);
  const keys = new Set(choices.map(filterKey));
  if (!keys.has(current)) choices.push(s.prefs.filter);
  const visibleIds = wall.map((n) => n.id);
  const sheetNote = s.ui.sheet ? s.notes.get(s.ui.sheet) : null;

  let body;
  if (s.ui.denied) body = h("p", { class: "msg", "data-testid": "wall-denied" }, t("noPermission"));
  else if (s.ui.loading) body = h("p", { class: "msg", "data-testid": "wall-loading" }, t("loading"));
  else if (!wall.length) body = h("p", { class: "msg", "data-testid": "wall-empty" }, s.prefs.filter.kind === "pinned" ? t("emptyPinned") : t("empty"));
  else body = h("div", { class: "grid", "data-testid": "wall-grid" }, wall.map((n) => sticky(s, n, t, a)));

  return h(
    "main",
    { id: "wall" },
    h(
      "div",
      { class: "bar" },
      h("label", { for: "filter" }, t("filter")),
      h(
        "select",
        { id: "filter", "data-testid": "filter", value: current, onchange: (e) => a.setFilter(e.target.value) },
        choices.map((f) => h("option", { value: filterKey(f) }, filterLabel(t, f))),
      ),
    ),
    body,
    sheetNote ? sheet(s, sheetNote, t, a, visibleIds) : null,
    s.ui.toast ? h("div", { class: "toast", role: "status", "data-testid": "toast" }, s.ui.toast) : null,
  );
}
