// The Inbox view (the settings page is settings.js). DOM built with createElement and textContent only: message text is
// never parsed as HTML.

import { forwardable, h, icon } from "./dom.js";
import { HISTORY_MAX } from "./controller.js";
import { errorText } from "./i18n.js";

export { h };

const PREVIEW = 400;

/** session: { ctl, onSwap(fn) }. The controller is replaced when the user changes the mode or links an account in the settings. */
export function mount(session, { t, client, locale }) {
  let ctl = session.ctl;
  const body = h("div", { class: "app" });
  document.body.replaceChildren(body);
  let dirty = false;
  let historyOpen = true;
  let confirmingClear = false;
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

  function outcomeEl(x) {
    if (x.kind === "discarded") return h("span", { class: "tag" }, t("histDiscarded"));
    const live = x.note ? ctl.notes.find((n) => n.id === x.note) : null;
    const title = (live?.title ?? x.title) || t("untitled");
    const label = x.kind === "append" ? t("histAddedTo", { title })
      : x.group ? (x.title ? t("histNewNoteIn", { title, group: x.group }) : t("histNewNoteGroup", { group: x.group }))
        : t("histNewNote", { title });
    // The note's title opens it in the app; the note may be gone, then the host does nothing.
    return x.note
      ? h("button", { class: "linkbtn", type: "button", onclick: () => ctl.openNote(x.note) }, label)
      : h("span", {}, label);
  }

  function doneCard(x) {
    const text = x.text.length >= 200 ? x.text + "…" : x.text;
    return h("div", { class: "card done" },
      h("div", { class: "meta" }, [x.from ? t("histFrom", { name: x.from }) : null, t("received", { time: fmt(x.received) }), t("histHandled", { time: fmt(new Date(x.at).toISOString()) })].filter(Boolean).join(" · ")),
      h("div", { class: "text" }, text),
      h("div", { class: "row" },
        h("span", { class: "tag" }, t("processed")), outcomeEl(x),
        h("button", { class: "btn", type: "button", onclick: () => ctl.deleteHistory(x.id) }, t("deleteEntry"))));
  }

  function historySection() {
    const list = ctl.processed;
    if (!list.length) return null;
    const head = h("div", { class: "head" },
      h("span", { class: "title" }, t("historyTitle", { n: list.length })),
      h("span", { class: "spacer" }),
      h("button", { class: "btn", type: "button", "aria-expanded": historyOpen ? "true" : "false", onclick: () => { historyOpen = !historyOpen; render(); } }, historyOpen ? t("historyHide") : t("historyShow")));
    const parts = [head];
    if (historyOpen) {
      parts.push(h("div", { class: "note" }, t("historyKeeps", { n: HISTORY_MAX })));
      if (confirmingClear) {
        parts.push(h("div", { class: "row", role: "alertdialog" }, h("span", {}, t("clearConfirm", { n: list.length })),
          h("button", { class: "btn danger", type: "button", onclick: () => { confirmingClear = false; ctl.clearHistory(); } }, t("deleteEntry")),
          h("button", { class: "btn", type: "button", onclick: () => { confirmingClear = false; render(); } }, t("cancel"))));
      } else {
        parts.push(h("div", { class: "row" }, h("button", { class: "btn", type: "button", onclick: () => { confirmingClear = true; render(); } }, t("clearProcessed"))));
      }
      parts.push(...list.map(doneCard));
    }
    return h("div", { class: "history" }, parts);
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

  const openSettings = () => client.call("settings.open", {}).catch(() => {});
  const settingsButton = () => h("button", { class: "btn primary", type: "button", onclick: openSettings }, t("openSettings"));

  /** The state banner of direct mode: what stops messages from arriving, and the one action for it. */
  function directBanner() {
    const s = ctl.state;
    const retry = h("button", { class: "btn", type: "button", onclick: () => ctl.retry() }, t("tryAgain"));
    if (ctl.full) return h("div", { class: "state", role: "status" }, t("full"));
    switch (s) {
      case "webhook": return h("div", { class: "state" }, h("div", {}, t("webhook")), h("div", { class: "row" }, retry, settingsButton()));
      case "conflict": return h("div", { class: "state" }, h("div", {}, t("conflict")), h("div", { class: "row" }, retry));
      case "revoked": return h("div", { class: "state" }, h("div", {}, t("revoked2")), h("div", { class: "row" }, settingsButton()));
      case "net-off": return h("div", { class: "state" }, h("div", {}, t("netOff")), h("div", { class: "row" }, settingsButton()));
      case "offline": return h("div", { class: "state", role: "status" }, h("div", {}, t("offline")), h("div", { class: "row" }, retry));
      case "linked": return null;
      default: return h("div", { class: "state" }, h("div", {}, t("notSetUp")), h("div", { class: "row" }, settingsButton()));
    }
  }

  function inboxPane() {
    const status = ctl.error && !ctl.revoked && ctl.mode !== "direct"
      ? h("div", { class: "status err", role: "status" }, t("fetchFailed", { code: ctl.error }))
      : h("div", { class: "status", role: "status" },
        ctl.fetching ? t("fetching") : t(ctl.listening ? "listening" : "lastFetch", { time: ctl.lastFetch ? fmt(ctl.lastFetch) : t("never") }));
    const parts = [status];
    if (ctl.mode === "direct") {
      parts.push(directBanner());
      if (ctl.items.length) parts.push(h("div", { class: "list" }, ctl.items.map(card)));
      else if (ctl.state === "linked" && !ctl.full) parts.push(h("div", { class: "state" }, h("div", {}, t("empty")), h("div", { class: "small" }, t("directWhen"))));
      return parts;
    }
    if (ctl.revoked) parts.push(h("div", { class: "state" }, t("revoked")));
    else if (!ctl.paired) parts.push(h("div", { class: "state" }, h("div", {}, t("notPaired")), h("div", { class: "row" }, settingsButton())));
    else if (!ctl.items.length) parts.push(h("div", { class: "state" }, t("empty")));
    else parts.push(h("div", { class: "list" }, ctl.items.map(card)));
    return parts;
  }

  function render() {
    dirty = false;
    const bar = h("div", { class: "bar" },
      h("strong", {}, t("inbox")),
      h("span", { class: "spacer" }),
      h("button", {
        class: "btn icon" + (ctl.fetching ? " spin" : ""), type: "button", title: t("refresh"), "aria-label": t("refresh"),
        "aria-busy": ctl.fetching ? "true" : "false", disabled: ctl.fetching || !ctl.paired, onclick: () => ctl.refresh(),
      }, icon(["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"])));
    body.replaceChildren(...[bar, ...inboxPane(), historySection()].filter(Boolean));
  }

  const onChange = () => {
    // Do not rebuild under a select the user has open.
    if (document.activeElement && document.activeElement.tagName === "SELECT") { dirty = true; return; }
    render();
  };
  // The view mounts before session.init() has built the first controller, so ctl is null until the first swap.
  let off = ctl ? ctl.onChange(onChange) : () => {};
  session.onSwap((next) => { off(); ctl = next; off = ctl.onChange(onChange); expanded.clear(); render(); });
  document.addEventListener("focusout", () => { if (dirty) setTimeout(() => { if (dirty) render(); }, 0); });
  if (ctl) render();
}
