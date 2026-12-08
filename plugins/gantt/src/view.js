// DOM for the chart: toolbar, time axis, grouped rows with draggable bars, keyboard, announcements.
// Built with createElement and textContent only; sizes and positions go through element.style (CSSOM).
import { diffDays } from "./dates.js";
import { axisCells, axisRange, barGeometry, groupRows, keyAction, movePatch, applyPatch, GROUPS, PX_PER_DAY, ZOOMS } from "./model.js";
import { CSS } from "./style.js";

const GAP = "\u0001";

function h(doc, tag, props = {}, ...children) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false || v === null) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export function createView({ doc, controller, t, openNote, forwardKey }) {
  const win = doc.defaultView;
  const sheet = new win.CSSStyleSheet();
  sheet.replaceSync(CSS);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];

  const root = h(doc, "div", { class: "g", role: "region", "aria-label": t("title") });
  doc.body.append(root);
  const live = h(doc, "div", { class: "sr", role: "status", "aria-live": "polite" });

  let focusKey = null;
  let drag = null;
  let dirty = false;
  let first = true;
  let toastTimer = 0;
  let toastEl = null;
  let scroller = null;
  let model = { byKey: new Map(), order: [], range: null, ppd: 1 };

  const prefs = () => controller.state.prefs;
  const announce = (text) => { live.textContent = ""; live.textContent = text; };

  function rowLabel(row) {
    const to = row.due ? row.due.slice(0, 10) : row.to;
    const base = row.shape === "bar" ? t("rowBar", { title: row.title, from: row.from, to: row.to })
      : row.shape === "milestone" ? t("rowDue", { title: row.title, to })
        : t("rowOpen", { title: row.title, from: row.from });
    return row.done ? `${base}, ${t("doneSuffix")}` : base;
  }

  function place(bar, row) {
    const g = barGeometry(row, model.range, model.ppd);
    bar.style.left = g.left + "px";
    bar.style.width = g.width + "px";
  }

  function toolbar() {
    const p = prefs();
    const seg = h(doc, "div", { class: "seg", role: "group", "aria-label": t("zoom") });
    for (const z of ZOOMS) seg.append(h(doc, "button", { type: "button", text: t(z), "aria-pressed": String(p.zoom === z), onclick: () => controller.setPrefs({ zoom: z }) }));
    const sel = h(doc, "select", { "aria-label": t("groupBy"), onchange: (e) => controller.setPrefs({ groupBy: e.target.value }) });
    for (const g of GROUPS) {
      const o = h(doc, "option", { value: g, text: t("by" + g[0].toUpperCase() + g.slice(1)) });
      if (g === p.groupBy) o.selected = true;
      sel.append(o);
    }
    const hide = h(doc, "input", { type: "checkbox", onchange: (e) => controller.setPrefs({ hideDone: e.target.checked }) });
    hide.checked = p.hideDone;
    return h(doc, "div", { class: "tb", role: "toolbar", "aria-label": t("title") }, seg, sel,
      h(doc, "label", {}, hide, doc.createTextNode(t("hideDone"))),
      h(doc, "button", { type: "button", text: t("today"), onclick: scrollToToday }),
      h(doc, "span", { class: "help", text: t("help") }));
  }

  function scrollToToday() {
    if (!scroller || !model.range) return;
    const x = diffDays(controller.today(), model.range.from) * model.ppd;
    scroller.scrollLeft = Math.max(0, x - scroller.clientWidth / 3);
  }

  function axis(range, zoom, ppd) {
    const { top, bottom } = axisCells(range, zoom);
    const width = range.days * ppd;
    const band = (cells, label) => {
      const el = h(doc, "div", { class: "cells" });
      el.style.width = width + "px";
      for (const c of cells) {
        const cell = h(doc, "div", { class: c.weekend ? "cell we" : "cell", text: label(c) });
        cell.style.left = c.offset * ppd + "px";
        cell.style.width = c.span * ppd + "px";
        el.append(cell);
      }
      return el;
    };
    const month = (c) => (c.span * ppd >= 40 ? c.day.slice(0, 7) : "");
    const bottomLabel = zoom === "day" ? (c) => String(Number(c.day.slice(8))) : zoom === "week" ? (c) => (c.span * ppd >= 30 ? c.day.slice(5) : "") : (c) => (c.span * ppd >= 28 ? c.day.slice(5, 7) : "");
    return h(doc, "div", { class: "hd" },
      h(doc, "div", { class: "line" }, h(doc, "div", { class: "lab" }), band(top, month)),
      zoom === "month" ? null : h(doc, "div", { class: "line" }, h(doc, "div", { class: "lab" }), band(bottom, bottomLabel)));
  }

  function render() {
    const hadFocus = root.contains(doc.activeElement) && doc.activeElement.classList.contains("bar");
    const keepLeft = scroller ? scroller.scrollLeft : 0;
    const keepTop = scroller ? scroller.scrollTop : 0;
    const status = controller.state.status;
    root.replaceChildren(toolbar(), live);
    scroller = null;
    if (status !== "ready") {
      const body = h(doc, "div", { class: "msg", text: t(status === "loading" ? "loading" : status) });
      if (status === "error") body.append(doc.createElement("br"), h(doc, "button", { type: "button", text: t("retry"), onclick: () => controller.refresh() }));
      root.append(body);
      return;
    }
    const p = prefs();
    const today = controller.today();
    const groups = groupRows(controller.rows(), p, t("none"));
    const all = groups.flatMap((g) => g.rows);
    if (all.length === 0) { root.append(h(doc, "div", { class: "msg", text: t("empty") })); return; }
    const ppd = PX_PER_DAY[p.zoom];
    const range = axisRange(all, today, p.zoom);
    const byKey = new Map();
    const order = [];
    model = { byKey, order, range, ppd };
    const width = range.days * ppd;
    const content = h(doc, "div", { class: "content" });
    content.style.setProperty("--cell", (p.zoom === "day" ? ppd : p.zoom === "week" ? ppd * 7 : ppd * 30) + "px");
    content.style.width = `calc(var(--label-w) + ${width}px)`;
    content.append(axis(range, p.zoom, ppd));
    for (const g of groups) {
      const gh = h(doc, "div", { class: "line grp" }, h(doc, "div", { class: "lab", text: g.title, title: g.title }), h(doc, "div", { class: "cells" }));
      gh.lastChild.style.width = width + "px";
      content.append(gh);
      for (const row of g.rows) {
        const key = g.key + GAP + row.id;
        byKey.set(key, row);
        order.push(key);
        content.append(rowEl(key, row, p.groupBy === "note" && row.kind === "item"));
      }
    }
    if (!byKey.has(focusKey)) focusKey = order[0];
    for (const el of content.querySelectorAll(".bar")) el.setAttribute("tabindex", el.dataset.key === focusKey ? "0" : "-1");
    const x = diffDays(today, range.from) * ppd;
    const line = h(doc, "div", { class: "today", "aria-hidden": "true" });
    line.style.left = `calc(var(--label-w) + ${x + ppd / 2}px)`;
    content.append(line);
    scroller = h(doc, "div", { class: "scroll" }, content);
    root.append(scroller);
    if (toastEl) root.append(toastEl);
    scroller.scrollLeft = keepLeft;
    scroller.scrollTop = keepTop;
    if (first) { first = false; scrollToToday(); }
    if (hadFocus && focusKey) focusBar(focusKey);
  }

  function rowEl(key, row, indent) {
    const bar = h(doc, "div", {
      class: `bar ${row.shape}${row.done ? " done" : ""}`, role: "button", tabindex: "-1", "data-key": key,
      "aria-label": rowLabel(row), "aria-keyshortcuts": "Alt+ArrowLeft Alt+ArrowRight Shift+Alt+ArrowLeft Shift+Alt+ArrowRight",
    });
    place(bar, row);
    if (row.shape === "bar") bar.append(h(doc, "span", { class: "hl s", "data-part": "start", title: t("startHandle") }));
    if (row.shape === "bar" || row.shape === "open") bar.append(h(doc, "span", { class: "hl e", "data-part": "end", title: t("endHandle") }));
    const track = h(doc, "div", { class: "track" }, bar);
    track.style.width = model.range.days * model.ppd + "px";
    const lab = h(doc, "div", { class: `lab${row.done ? " done" : ""}${indent ? " dim" : ""}`, text: row.title, title: row.title });
    return h(doc, "div", { class: "line row" }, lab, track);
  }

  function focusBar(key) {
    focusKey = key;
    for (const el of root.querySelectorAll(".bar")) {
      el.setAttribute("tabindex", el.dataset.key === key ? "0" : "-1");
      if (el.dataset.key === key) el.focus({ preventScroll: false });
    }
  }

  function toast(text) {
    toastEl = h(doc, "div", { class: "toast", role: "alert", text });
    root.append(toastEl);
    win.clearTimeout(toastTimer);
    toastTimer = win.setTimeout(() => { toastEl?.remove(); toastEl = null; }, 4000);
  }

  function change(row, patch) {
    const today = controller.today();
    const next = applyPatch(row, patch, today);
    announce(next.shape === "milestone" ? t("movedDue", { title: row.title, to: next.to }) : t("moved", { title: row.title, from: next.from, to: next.to }));
    return controller.commit(row, patch);
  }

  // -- drag ---------------------------------------------------------------------------------------
  root.addEventListener("pointerdown", (e) => {
    const bar = e.target.closest?.(".bar");
    if (!bar || e.button !== 0 || drag) return;
    const row = model.byKey.get(bar.dataset.key);
    if (!row) return;
    focusKey = bar.dataset.key;
    const part = e.target.dataset?.part;
    drag = { bar, row, mode: part === "start" ? "start" : part === "end" ? "end" : "move", x0: e.clientX, days: 0, id: e.pointerId, moved: false };
    bar.setPointerCapture?.(e.pointerId);
    bar.focus();
  });
  root.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const days = Math.round((e.clientX - drag.x0) / model.ppd);
    if (days === drag.days) return;
    drag.days = days;
    if (days !== 0) drag.moved = true;
    drag.bar.classList.add("dragging");
    const patch = movePatch(drag.row, drag.mode, days, "day", controller.today());
    place(drag.bar, patch ? applyPatch(drag.row, patch, controller.today()) : drag.row);
  });
  const endDrag = (e, cancel) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    d.bar.classList.remove("dragging");
    const patch = cancel ? null : movePatch(d.row, d.mode, d.days, "day", controller.today());
    if (patch) void change(d.row, patch);
    else place(d.bar, d.row);
    if (dirty) { dirty = false; render(); }
  };
  root.addEventListener("pointerup", (e) => endDrag(e, false));
  root.addEventListener("pointercancel", (e) => endDrag(e, true));
  root.addEventListener("dblclick", (e) => {
    const bar = e.target.closest?.(".bar");
    const row = bar && model.byKey.get(bar.dataset.key);
    if (row) openNote(row);
  });

  // -- keyboard -----------------------------------------------------------------------------------
  root.addEventListener("keydown", (e) => {
    const bar = e.target.closest?.(".bar");
    if (!bar) return;
    const action = keyAction(e);
    if (!action) return;
    const row = model.byKey.get(bar.dataset.key);
    if (!row) return;
    const idx = model.order.indexOf(bar.dataset.key);
    const unit = prefs().zoom;
    switch (action.type) {
      case "shift":
      case "resize": {
        e.preventDefault();
        const patch = movePatch(row, action.type === "shift" ? "move" : "end", action.n, unit, controller.today());
        if (patch) void change(row, patch);
        else announce(t("cannot"));
        return;
      }
      case "focus": {
        e.preventDefault();
        const to = action.to === "first" ? 0 : action.to === "last" ? model.order.length - 1 : idx + (action.to === "next" ? 1 : -1);
        const key = model.order[Math.max(0, Math.min(model.order.length - 1, to))];
        if (key) focusBar(key);
        return;
      }
      case "scroll":
        e.preventDefault();
        scroller.scrollLeft += action.n * model.ppd * 7;
        return;
      case "open":
        e.preventDefault();
        openNote(row);
        return;
      case "cancel":
        if (drag) { e.preventDefault(); endDrag({ pointerId: drag.id }, true); }
    }
  });
  doc.addEventListener("keydown", (e) => {
    if (e.defaultPrevented) return;
    forwardKey(e);
  });

  return {
    render() {
      if (drag) { dirty = true; return; }
      render();
    },
    toast,
    dispose() {
      sheet.replaceSync("");
      root.remove();
    },
  };
}

