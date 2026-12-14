// The Inbox view and the settings panel. DOM built with createElement and textContent only: message text is
// never parsed as HTML.

import { DEFAULT_INTERVAL_MIN } from "./controller.js";
import { errorText } from "./i18n.js";

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "selected" || k === "disabled" || k === "hidden") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(typeof kid === "string" ? document.createTextNode(kid) : kid);
  }
  return el;
}

const PREVIEW = 400;
const INTERVALS = [1, 5, 15, 60];

/** Keydowns the view did not handle go to the host, as the plugin SDK rule says. */
function forwardable(e) {
  if (e.isComposing || e.keyCode === 229 || e.key === "Process" || e.key === "Dead") return null;
  if (!e.key || e.key.length > 32 || (e.code ?? "").length > 32) return null;
  if (["Control", "Alt", "AltGraph", "Meta", "Shift", "OS", "CapsLock", "Fn"].includes(e.key)) return null;
  const shortcut = e.ctrlKey || e.altKey || e.metaKey || e.key === "Escape" || /^F([1-9]|1[0-2])$/.test(e.key);
  if (!shortcut) return null;
  return { key: e.key, code: e.code ?? "", ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey };
}

export function mount(ctl, { t, client, locale }) {
  const body = h("div", { class: "app" });
  document.body.replaceChildren(body);
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    const k = forwardable(e);
    if (k) client.emit("keys.forward", k);
  });

  let showSettings = false;
  let dirty = false;
  const expanded = new Set();
  const fmt = (iso) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString(locale || undefined);
  };
  const noteTitle = (id) => ctl.notes.find((n) => n.id === id)?.title ?? id;

  function optionLabel(o) {
    switch (o.type) {
      case "append": return t("addTo", { title: noteTitle(o.note) });
      case "new":
        if (o.group) return o.title ? t("newNoteInTitled", { group: o.group, title: o.title }) : t("newNoteInGroup", { group: o.group });
        return o.title ? t("newNoteTitled", { title: o.title }) : t("newNote");
      case "newIn": return t("newNoteIn");
      case "pickNote": return t("addToNote");
      case "createGroup": return t("createGroup", { group: o.group });
      default: return t("discard");
    }
  }

  function card(item) {
    if (item.status !== "ok") {
      return h("div", { class: "card" },
        h("div", { class: "meta" }, t("received", { time: fmt(item.received) })),
        h("div", { class: "error" }, t("unreadable", { code: item.code })),
        h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => ctl.discard(item.id) }, t("discard"))));
    }
    const text = item.message.text;
    const long = text.length > PREVIEW;
    const open = expanded.has(item.id);
    const textEl = h("div", { class: "text" + (open ? " full" : "") }, long && !open ? [...text].slice(0, PREVIEW).join("") + "…" : text);
    const parts = [h("div", { class: "meta" }, t("received", { time: fmt(item.received) })), textEl];
    if (long) {
      parts.push(h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => {
        if (expanded.has(item.id)) expanded.delete(item.id); else expanded.add(item.id);
        render();
      } }, open ? t("showLess") : t("showMore"))));
    }
    if (item.claim && !item.claim.self) {
      parts.push(h("div", { class: "reason" }, t("beingPlaced", { name: item.claim.name || t("holder") })));
      parts.push(h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => ctl.takeOver(item.id) }, t("takeOver"))));
    } else if (item.resolution.action === "ask" || item.manual || item.error || !ctl.prefs.autoPlace) {
      parts.push(...choices(item));
    }
    if (item.error) parts.push(h("div", { class: "error", role: "alert" }, errorText(t, item.error)));
    return h("div", { class: "card" }, parts);
  }

  function choices(item) {
    const r = item.resolution;
    const reason = r.action === "ask" ? r.reason : "none";
    const sel = h("select", { "aria-label": t("place"), onchange: (e) => { ctl.setSelected(item.id, e.target.value); sync(); } },
      item.options.map((o) => h("option", { value: o.key, selected: o.key === item.selected }, optionLabel(o))));
    const groups = ctl.groupList;
    const groupSel = h("select", { "aria-label": t("pickGroup"), onchange: (e) => ctl.setPick(item.id, "group", e.target.value) },
      h("option", { value: "" }, groups.length ? t("choose") : t("noGroups")),
      groups.map((g) => h("option", { value: g, selected: item.picks.group === g }, g)));
    const noteSel = h("select", { "aria-label": t("pickNote"), onchange: (e) => ctl.setPick(item.id, "note", e.target.value) },
      h("option", { value: "" }, t("choose")),
      ctl.noteList.map((n) => h("option", { value: n.id, selected: item.picks.note === n.id }, n.group ? t("noteIn", { title: n.title, group: n.group }) : n.title)));
    const confirm = h("div", { class: "small reason" });
    function sync() {
      const o = item.options.find((x) => x.key === sel.value);
      groupSel.hidden = o?.type !== "newIn";
      noteSel.hidden = o?.type !== "pickNote";
      confirm.textContent = o?.type === "createGroup" ? t("createGroupConfirm", { group: o.group }) : "";
    }
    sync();
    const go = h("button", { class: "btn primary", type: "button", onclick: () => ctl.choose(item.id, sel.value) },
      item.options.find((o) => o.key === item.selected)?.type === "discard" ? t("discard") : t("place"));
    sel.addEventListener("change", () => { go.textContent = sel.value === "discard" ? t("discard") : t("place"); });
    return [
      r.action === "ask" ? h("div", { class: "reason" }, t("reason" + reason.replace(/-/g, ""))) : null,
      h("div", { class: "row" }, sel, groupSel, noteSel),
      confirm,
      h("div", { class: "row" }, go),
    ];
  }

  function inboxPane() {
    const status = ctl.error && !ctl.revoked
      ? h("div", { class: "status err", role: "status" }, t("fetchFailed", { code: ctl.error }))
      : h("div", { class: "status", role: "status" },
        ctl.fetching ? t("fetching") : t("lastFetch", { time: ctl.lastFetch ? fmt(ctl.lastFetch) : t("never") }));
    let list;
    if (ctl.revoked) list = h("div", { class: "state" }, t("revoked"));
    else if (!ctl.paired) list = h("div", { class: "state" }, t("notPaired"));
    else if (!ctl.items.length) list = h("div", { class: "state" }, t("empty"));
    else list = h("div", { class: "list" }, ctl.items.map(card));
    return [status, list];
  }

  function settingsPane() {
    const a = ctl.account;
    const box = h("div", { class: "box" });
    const origin = h("input", { type: "text", id: "host", value: ctl.userOrigin ?? ctl.prefs.origin, autocomplete: "off", spellcheck: "false", disabled: Boolean(a) });
    const name = h("input", { type: "text", id: "dev", value: ctl.prefs.deviceName, autocomplete: "off", maxlength: "64", disabled: Boolean(a) });
    if (!a) {
      box.append(
        h("label", { class: "field", for: "host" }, t("hostUrl"), origin, h("span", { class: "small" }, t("hostHint"))),
        h("div", { class: "small" }, ctl.userOrigin ? t("currentHost", { origin: ctl.userOrigin }) : t("noHost")),
        h("label", { class: "field", for: "dev" }, t("deviceName"), name),
        h("div", { class: "actions" }, h("button", { class: "btn primary", type: "button", onclick: () => ctl.startPair(origin.value, name.value) }, t("pair"))));
    } else if (ctl.pending) {
      box.append(
        h("div", {}, t("sendPair")),
        h("div", { class: "code" }, a.code ? `/pair ${a.code}` : t("pairing")),
        h("div", { class: "small", role: "status" }, t("waitingPair")),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: () => ctl.cancelPair() }, t("cancel"))));
    } else {
      box.append(
        h("div", {}, t("pairedWith", { name: a.telegram?.username ? `${a.telegram.name} (@${a.telegram.username})` : a.telegram?.name ?? "Telegram" })),
        h("div", { class: "small" }, t("pairedDevice", { device: a.deviceName ?? "" }) + " · " + a.origin),
        h("label", { class: "field" }, h("span", {}, h("input", { type: "checkbox", checked: ctl.prefs.autoPlace, onchange: (e) => ctl.setPrefs({ autoPlace: e.target.checked }) }), " ", t("autoPlace"))),
        h("label", { class: "field" }, t("interval"),
          h("select", { onchange: (e) => ctl.setPrefs({ intervalMin: Number(e.target.value) }) },
            INTERVALS.map((n) => h("option", { value: String(n), selected: n === (ctl.prefs.intervalMin || DEFAULT_INTERVAL_MIN) }, t("minutes", { n }))))),
        h("div", { class: "actions" }, h("button", { class: "btn danger", type: "button", onclick: () => ctl.unpair() }, t("unpair"))));
    }
    if (ctl.pairError) {
      box.append(h("div", { class: "error", role: "alert" }, errorText(t, ctl.pairError)));
      if (ctl.pairError === "unpair-failed") {
        box.append(h("div", { class: "actions" }, h("button", { class: "btn danger", type: "button", onclick: () => ctl.unpair({ force: true }) }, t("unpairHere"))));
      }
    }
    return h("div", { class: "settings" }, box);
  }

  function render() {
    dirty = false;
    const settings = showSettings || (!ctl.account && !ctl.items.length);
    const bar = h("div", { class: "bar" },
      h("strong", {}, settings ? t("settingsTitle") : t("inbox")),
      h("span", { class: "spacer" }),
      ctl.paired && !settings ? h("button", { class: "btn", type: "button", disabled: ctl.fetching, onclick: () => ctl.refresh() }, t("fetchNow")) : null,
      h("button", { class: "btn", type: "button", onclick: () => { showSettings = !settings; render(); } }, settings && ctl.account ? t("back") : t("settings")));
    body.replaceChildren(bar, ...(settings ? [settingsPane()] : inboxPane()));
  }

  ctl.onChange(() => {
    // Do not rebuild under a select the user has open.
    if (document.activeElement && document.activeElement.tagName === "SELECT") { dirty = true; return; }
    render();
  });
  document.addEventListener("focusout", () => { if (dirty) setTimeout(() => { if (dirty) render(); }, 0); });
  render();
  return { openSettings() { showSettings = true; render(); } };
}
