// The board UI: DOM built with createElement only (no HTML strings), drag with pointer events,
// keyboard operation, a "Move to" menu and a settings panel.

import { COLORS } from "./styles.js";
import { BUILTIN_KEYS, MODES, OTHER, columnsFor } from "./model.js";

const HOLD_MS = 450;
const MOVE_PX = 5;

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false || k === "style") continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value" || k === "checked" || k === "selected" || k === "disabled") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(typeof kid === "string" ? document.createTextNode(kid) : kid);
  }
  return el;
}

/** Keydowns the board did not handle go to the host, as the plugin SDK rule says. */
function forwardable(e) {
  if (e.isComposing || e.keyCode === 229 || e.key === "Process" || e.key === "Dead") return null;
  if (!e.key || e.key.length > 32 || (e.code ?? "").length > 32) return null;
  if (["Control", "Alt", "AltGraph", "Meta", "Shift", "OS", "CapsLock", "Fn"].includes(e.key)) return null;
  const shortcut = e.ctrlKey || e.altKey || e.metaKey || e.key === "Escape" || /^F([1-9]|1[0-2])$/.test(e.key);
  if (!shortcut) return null;
  return { key: e.key, code: e.code ?? "", ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey };
}

export function mount(ctl, { t, client }) {
  const live = h("div", { class: "sr", role: "status", "aria-live": "polite" });
  const toastEl = h("div", { class: "toast", role: "status", hidden: true });
  const bar = h("div", { class: "bar" });
  const hint = h("div", { class: "hint" }, t("keyHelp"));
  const boardEl = h("div", { class: "board", role: "region", "aria-label": t("board") });
  const settingsEl = h("div", { class: "settings", hidden: true });
  const app = h("div", { class: "app" }, bar, hint, boardEl, settingsEl, toastEl, live);
  document.body.replaceChildren(app);

  let drag = null;
  let dirty = false;
  let focusKey = null;
  let wantFocus = null;
  let toastTimer = 0;
  let lastToast = 0;
  let menuEl = null;
  let adding = null;
  let suppressClickUntil = 0;

  const colTitle = (c) => (c.i18n ? t(c.i18n) : c.title || c.label || c.value || "");

  // ---- bar ---------------------------------------------------------------------------------------
  let barSig = "";
  function renderBar() {
    const sig = JSON.stringify([ctl.boards.map((b) => [b.id, b.name]), ctl.active]);
    if (sig === barSig) return;
    barSig = sig;
    const select = h(
      "select",
      { "aria-label": t("board"), onchange: (e) => void ctl.selectBoard(e.target.value) },
      ctl.boards.map((b) => h("option", { value: b.id, selected: b.id === ctl.board.id }, b.name)),
    );
    bar.replaceChildren(
      select,
      h("button", { type: "button", onclick: () => void newBoard() }, t("newBoard")),
      h("span", { class: "spacer" }),
      h("button", { type: "button", onclick: () => void ctl.refresh() }, t("refresh")),
      h("button", { type: "button", onclick: () => openSettings() }, t("settings")),
    );
  }
  async function newBoard() {
    await ctl.newBoard(t("newName", { n: ctl.boards.length + 1 }));
    openSettings();
  }

  // ---- toast ---------------------------------------------------------------------------------------
  function renderToast() {
    if (!ctl.toast || ctl.toast.id === lastToast) return;
    lastToast = ctl.toast.id;
    toastEl.textContent = t(ctl.toast.key);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, 4500);
  }

  // ---- board ---------------------------------------------------------------------------------------
  function render() {
    if (drag) { dirty = true; return; }
    renderBar();
    renderToast();
    if (!ctl.ready) {
      boardEl.replaceChildren(h("div", { class: "state" }, t("loading")));
      return;
    }
    if (ctl.error) {
      boardEl.replaceChildren(h("div", { class: "state" }, t("loadFailed")));
      return;
    }
    const keepScroll = boardEl.scrollLeft;
    const cols = ctl.columns();
    const firstKey = (cols.find((c) => c.cards.length) ?? { cards: [{}] }).cards[0].key;
    if (!cols.some((c) => c.cards.some((x) => x.key === focusKey))) focusKey = firstKey ?? null;
    boardEl.replaceChildren(...cols.map((c) => renderColumn(c)));
    boardEl.scrollLeft = keepScroll;
    if (wantFocus) {
      const el = findCard(wantFocus.key) ?? findCard(wantFocus.alias, "alias");
      if (el) { el.focus(); focusKey = el.dataset.key; wantFocus = null; }
    }
  }

  function findCard(value, attr = "key") {
    if (!value) return null;
    for (const el of boardEl.querySelectorAll(".card")) if (el.dataset[attr] === value) return el;
    return null;
  }

  function renderColumn(col) {
    const canAdd = ctl.canAdd(col);
    const collapseLabel = t(col.collapsed ? "expand" : "collapse");
    const head = h(
      "div", { class: "col-head" },
      h("button", {
        type: "button", class: "name", "aria-expanded": String(!col.collapsed), title: collapseLabel,
        onclick: () => void ctl.toggleCollapsed(col.id),
      }, colTitle(col)),
      h("span", { class: "count", "aria-label": t("cards", { n: col.cards.length }) }, String(col.cards.length)),
      canAdd ? h("button", {
        type: "button", class: "add", "aria-label": `${t("addCard")}: ${colTitle(col)}`, title: t("addCard"),
        onclick: () => { adding = col.id; render(); },
      }, "+") : null,
    );
    const list = h(
      "div", { class: "cards", role: "list", "data-list": col.id },
      col.cards.length === 0 ? h("div", { class: "empty" }, t("empty")) : null,
      col.cards.map((c) => renderCard(c, col)),
    );
    const adder = adding === col.id ? renderAdder(col) : null;
    return h(
      "section",
      { class: "col" + (col.collapsed ? " collapsed" : ""), "data-col": col.id, "aria-label": colTitle(col) },
      head, list, adder,
    );
  }

  function renderAdder(col) {
    const input = h("input", {
      type: "text", placeholder: t("addPlaceholder"), "aria-label": `${t("addCard")}: ${colTitle(col)}`,
      onkeydown: (e) => {
        e.stopPropagation();
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter" && input.value.trim()) {
          const text = input.value;
          input.value = "";
          void ctl.addCard(col.id, text);
        } else if (e.key === "Escape") {
          adding = null;
          render();
        }
      },
    });
    queueMicrotask(() => input.focus());
    return h("div", { class: "adder" }, input);
  }

  function renderCard(card, col) {
    const color = card.color ? COLORS[String(card.color).toLowerCase()] : null;
    const meta = [];
    if (card.title) meta.push(h("span", { class: "chip" }, card.title));
    if (card.due) meta.push(h("span", { class: "chip" }, t("dueOn", { d: String(card.due).slice(0, 10) })));
    const el = h(
      "div",
      {
        class: "card" + (card.resolved ? " resolved" : "") + (ctl.overrides.has(card.key) ? " pending" : ""),
        role: "listitem", tabindex: card.key === focusKey ? "0" : "-1",
        "data-key": card.key, "data-alias": card.alias, "data-col": col.id,
        "aria-label": card.text, "aria-roledescription": "card",
        onpointerdown: (e) => onPointerDown(e, el, card),
        onkeydown: (e) => onCardKey(e, card, col),
        onfocus: () => { focusKey = card.key; },
        onclick: () => { if (Date.now() > suppressClickUntil) void ctl.open(card); },
        oncontextmenu: (e) => { e.preventDefault(); openMenu(card, col, el); },
      },
      h("div", { class: "text" }, card.text),
      meta.length ? h("div", { class: "meta" }, meta) : null,
      h("button", {
        type: "button", class: "menu-btn", tabindex: "-1", "aria-label": `${t("cardMenu")}: ${card.text}`,
        "aria-haspopup": "menu", onpointerdown: (e) => e.stopPropagation(),
        onclick: (e) => { e.stopPropagation(); openMenu(card, col, el); },
      }, "⋯"),
    );
    if (color) el.style.setProperty("border-inline-start-color", color);
    return el;
  }

  // ---- keyboard ------------------------------------------------------------------------------------
  function cardsOf(colId) {
    return [...boardEl.querySelectorAll(`.cards[data-list="${CSS.escape(colId)}"] .card`)];
  }

  async function moveBy(card, col, dir) {
    const cols = ctl.columns();
    const i = cols.findIndex((c) => c.id === col.id);
    const next = cols[i + dir];
    if (!next) return;
    wantFocus = { key: card.key, alias: card.alias };
    const result = await ctl.move(card.key, next.id, next.cards.length);
    if (result === "ok") live.textContent = t("movedTo", { c: colTitle(next) });
    else wantFocus = { key: card.key, alias: card.alias };
    render();
  }

  async function reorder(card, col, dir) {
    const i = col.cards.findIndex((c) => c.key === card.key);
    const j = i + dir;
    if (j < 0 || j >= col.cards.length) return;
    wantFocus = { key: card.key, alias: card.alias };
    await ctl.move(card.key, col.id, j);
    render();
  }

  function onCardKey(e, card, col) {
    if (e.isComposing || e.keyCode === 229) return;
    const plain = !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey;
    const el = e.currentTarget;
    const list = cardsOf(col.id);
    const idx = list.indexOf(el);
    const focusCol = (dir) => {
      const cols = [...boardEl.querySelectorAll(".col")];
      let c = cols.findIndex((x) => x.dataset.col === col.id) + dir;
      while (c >= 0 && c < cols.length) {
        const cs = cardsOf(cols[c].dataset.col);
        if (cs.length) { cs[Math.min(idx, cs.length - 1)].focus(); return; }
        c += dir;
      }
    };
    let handled = true;
    if (e.ctrlKey && e.shiftKey && !e.altKey && e.key === "ArrowRight") void moveBy(card, col, 1);
    else if (e.ctrlKey && e.shiftKey && !e.altKey && e.key === "ArrowLeft") void moveBy(card, col, -1);
    else if (e.ctrlKey && e.shiftKey && !e.altKey && e.key === "ArrowDown") void reorder(card, col, 1);
    else if (e.ctrlKey && e.shiftKey && !e.altKey && e.key === "ArrowUp") void reorder(card, col, -1);
    else if (plain && e.key === "ArrowDown") list[Math.min(idx + 1, list.length - 1)]?.focus();
    else if (plain && e.key === "ArrowUp") list[Math.max(idx - 1, 0)]?.focus();
    else if (plain && e.key === "ArrowRight") focusCol(1);
    else if (plain && e.key === "ArrowLeft") focusCol(-1);
    else if (plain && e.key === "Enter") void ctl.open(card);
    else if (plain && (e.key === "m" || e.key === "M" || e.key === "ContextMenu")) openMenu(card, col, el);
    else if (e.key === "F10" && e.shiftKey) openMenu(card, col, el);
    else handled = false;
    if (handled) { e.preventDefault(); return; }
    const f = forwardable(e);
    if (f) client.emit("keys.forward", f);
  }

  // ---- move menu -----------------------------------------------------------------------------------
  function closeMenu(refocus) {
    if (!menuEl) return;
    const back = menuEl.returnTo;
    menuEl.remove();
    menuEl = null;
    if (refocus && back?.isConnected) back.focus();
  }

  function openMenu(card, col, anchor) {
    closeMenu(false);
    const cols = ctl.columns();
    const targets = columnsFor(ctl.board).map((c) => ({ ...c }));
    if (cols.some((c) => c.id === OTHER)) targets.push({ id: OTHER, i18n: "other" });
    const items = targets.filter((c) => c.id !== OTHER).map((c) =>
      h("button", {
        type: "button", role: "menuitemradio", "aria-checked": String(c.id === col.id),
        onclick: async () => {
          closeMenu(false);
          wantFocus = { key: card.key, alias: card.alias };
          const dest = cols.find((x) => x.id === c.id);
          const r = await ctl.move(card.key, c.id, dest ? dest.cards.length : 0);
          if (r === "ok") live.textContent = t("movedTo", { c: colTitle(c) });
          render();
        },
      }, colTitle(c)),
    );
    const menu = h(
      "div",
      {
        class: "menu", role: "menu", "aria-label": t("moveMenu"),
        onkeydown: (e) => {
          const btns = [...menu.querySelectorAll("button")];
          const i = btns.indexOf(document.activeElement);
          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(true); }
          else if (e.key === "ArrowDown") { e.preventDefault(); btns[(i + 1) % btns.length].focus(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); btns[(i - 1 + btns.length) % btns.length].focus(); }
          else if (e.key === "Tab") { e.preventDefault(); closeMenu(true); }
        },
      },
      h("div", { class: "head" }, t("moveMenu")),
      items,
    );
    menu.returnTo = anchor;
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    const mh = menu.offsetHeight;
    const top = Math.max(4, Math.min(r.bottom + 2, window.innerHeight - mh - 4));
    const left = Math.max(4, Math.min(r.left, window.innerWidth - menu.offsetWidth - 4));
    menu.style.setProperty("top", `${top}px`);
    menu.style.setProperty("left", `${left}px`);
    menuEl = menu;
    (menu.querySelector('[aria-checked="true"]') ?? menu.querySelector("button"))?.focus();
  }
  document.addEventListener("pointerdown", (e) => {
    if (menuEl && !menuEl.contains(e.target)) closeMenu(false);
  }, true);

  // ---- drag --------------------------------------------------------------------------------------
  function onPointerDown(e, el, card) {
    if (e.button !== 0 || drag || e.target.closest(".menu-btn")) return;
    const st = { el, card, id: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse", started: false, timer: 0 };
    drag = st;
    const cancel = () => endDrag(false);
    if (st.touch) {
      st.timer = setTimeout(() => {
        if (drag === st && !st.started) beginDrag(st, st.x, st.y);
      }, HOLD_MS);
    }
    const onMove = (ev) => {
      if (ev.pointerId !== st.id) return;
      if (!st.started) {
        const dist = Math.hypot(ev.clientX - st.x, ev.clientY - st.y);
        if (st.touch) { if (dist > 8) cancel(); st.lastX = ev.clientX; st.lastY = ev.clientY; return; }
        if (dist < MOVE_PX) return;
        beginDrag(st, ev.clientX, ev.clientY);
      }
      ev.preventDefault();
      moveDrag(st, ev.clientX, ev.clientY);
    };
    const onUp = (ev) => {
      if (ev.pointerId !== st.id) return;
      endDrag(ev.type === "pointerup" && st.started);
    };
    const onKey = (ev) => { if (ev.key === "Escape" && st.started) { ev.preventDefault(); endDrag(false); } };
    const onTouchMove = (ev) => { if (st.started) ev.preventDefault(); };
    st.cleanup = () => {
      clearTimeout(st.timer);
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
      document.removeEventListener("keydown", onKey, true);
      boardEl.removeEventListener("touchmove", onTouchMove);
    };
    document.addEventListener("pointermove", onMove);
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    document.addEventListener("keydown", onKey, true);
    boardEl.addEventListener("touchmove", onTouchMove, { passive: false });
  }

  function beginDrag(st, x, y) {
    st.started = true;
    closeMenu(false);
    const rect = st.el.getBoundingClientRect();
    st.dx = x - rect.left;
    st.dy = y - rect.top;
    st.ghost = st.el.cloneNode(true);
    st.ghost.classList.add("ghost");
    st.ghost.removeAttribute("id");
    st.ghost.style.setProperty("width", `${rect.width}px`);
    document.body.append(st.ghost);
    st.el.classList.add("dragging");
    st.placeholder = h("div", { class: "placeholder" });
    try { st.el.setPointerCapture?.(st.id); } catch { /* the pointer may already be gone */ }
    moveDrag(st, x, y);
  }

  function moveDrag(st, x, y) {
    st.ghost.style.setProperty("transform", `translate(${x - st.dx}px, ${y - st.dy}px)`);
    const edge = 36;
    const br = boardEl.getBoundingClientRect();
    if (x < br.left + edge) boardEl.scrollLeft -= 14;
    else if (x > br.right - edge) boardEl.scrollLeft += 14;
    const under = document.elementFromPoint(x, y);
    const colEl = under ? under.closest(".col") : null;
    for (const c of boardEl.querySelectorAll(".col.drop-target")) c.classList.remove("drop-target");
    if (!colEl) { st.placeholder.remove(); st.target = null; return; }
    colEl.classList.add("drop-target");
    const list = colEl.querySelector(".cards");
    const others = [...list.querySelectorAll(".card")].filter((c) => c !== st.el);
    let index = others.length;
    for (let i = 0; i < others.length; i++) {
      const r = others[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) { index = i; break; }
    }
    st.target = { colId: colEl.dataset.col, index };
    if (others[index]) list.insertBefore(st.placeholder, others[index]);
    else list.append(st.placeholder);
  }

  function endDrag(drop) {
    const st = drag;
    if (!st) return;
    st.cleanup();
    st.ghost?.remove();
    st.placeholder?.remove();
    st.el.classList.remove("dragging");
    for (const c of boardEl.querySelectorAll(".col.drop-target")) c.classList.remove("drop-target");
    drag = null;
    if (st.started) suppressClickUntil = Date.now() + 400;
    const target = st.target;
    if (drop && target) {
      wantFocus = { key: st.card.key, alias: st.card.alias };
      const name = colTitle(ctl.columns().find((c) => c.id === target.colId) ?? {});
      void ctl.move(st.card.key, target.colId, target.index).then((r) => {
        if (r === "ok") live.textContent = t("movedTo", { c: name });
        render();
      });
    }
    render();
  }

  // ---- settings ------------------------------------------------------------------------------------
  function openSettings() {
    const draft = JSON.parse(JSON.stringify(ctl.board));
    settingsEl.hidden = false;
    const redraw = () => settingsEl.replaceChildren(settingsForm(draft, redraw));
    redraw();
    settingsEl.querySelector("input")?.focus();
  }
  function closeSettings() {
    settingsEl.hidden = true;
    settingsEl.replaceChildren();
  }

  function field(label, control, hintText) {
    return h("label", { class: "field" }, h("span", {}, label), control, hintText ? h("span", { class: "small" }, hintText) : null);
  }

  function settingsForm(draft, redraw) {
    const text = (key, extra = {}) =>
      h("input", { type: "text", value: draft[key], oninput: (e) => { draft[key] = e.target.value; }, ...extra });
    const modeSel = h(
      "select",
      { onchange: (e) => { draft.mode = e.target.value; redraw(); } },
      MODES.map((m) => h("option", { value: m, selected: m === draft.mode }, t({ labels: "modeLabels", checkbox: "modeCheckbox", key: "modeKey" }[m]))),
    );
    const inboxSel = h(
      "select",
      { onchange: (e) => { draft.inbox = e.target.value || null; } },
      h("option", { value: "" }, t("noInboxChoice")),
      ctl.inboxChoices().map((n) => h("option", { value: n.id, selected: n.id === draft.inbox }, n.title || n.id)),
    );
    const parts = [
      field(t("name"), text("name")),
      field(t("query"), text("query"), t("queryHint")),
      field(t("mode"), modeSel),
    ];
    if (draft.mode === "key") parts.push(field(t("noteKey"), text("noteKey", { list: undefined }), t("noteKeyHint") + " (" + BUILTIN_KEYS.join(", ") + ")"));
    if (draft.mode !== "key") parts.push(field(t("inbox"), inboxSel));
    if (draft.mode !== "checkbox") {
      const isKey = draft.mode === "key";
      const rows = draft.columns.map((c, i) =>
        h(
          "div", { class: "row" },
          h("input", { type: "text", value: c.title, "aria-label": t("title"), placeholder: t("title"), oninput: (e) => { c.title = e.target.value; } }),
          h("input", {
            type: "text", value: isKey ? c.value : c.label, "aria-label": isKey ? t("value") : t("label"),
            placeholder: isKey ? t("value") : t("label"),
            oninput: (e) => { if (isKey) c.value = e.target.value; else c.label = e.target.value; },
          }),
          h(
            "div", { class: "tools" },
            isKey ? null : h("label", { class: "small" }, h("input", { type: "checkbox", checked: c.resolves, onchange: (e) => { c.resolves = e.target.checked; } }), " ", t("resolves")),
            h("button", { type: "button", class: "btn", "aria-label": t("up"), disabled: i === 0, onclick: () => { swap(draft.columns, i, i - 1); redraw(); } }, "↑"),
            h("button", { type: "button", class: "btn", "aria-label": t("down"), disabled: i === draft.columns.length - 1, onclick: () => { swap(draft.columns, i, i + 1); redraw(); } }, "↓"),
            h("button", { type: "button", class: "btn danger", onclick: () => { draft.columns.splice(i, 1); redraw(); } }, t("remove")),
          ),
        ),
      );
      parts.push(h(
        "fieldset", {},
        h("legend", {}, t("columns")),
        rows,
        h("button", {
          type: "button", class: "btn",
          onclick: () => { draft.columns.push({ id: `c-${Math.random().toString(36).slice(2, 8)}`, title: "", label: "", value: "", resolves: false }); redraw(); },
        }, t("addColumn")),
      ));
    }
    parts.push(h(
      "div", { class: "actions" },
      h("button", { type: "button", class: "btn primary", onclick: async () => { await ctl.saveBoard(draft); closeSettings(); } }, t("save")),
      h("button", { type: "button", class: "btn", onclick: closeSettings }, t("close")),
      ctl.boards.length > 1 ? h("button", { type: "button", class: "btn danger", onclick: async () => { await ctl.deleteBoard(draft.id); closeSettings(); } }, t("deleteBoard")) : null,
    ));
    return h("form", { onsubmit: (e) => e.preventDefault(), onkeydown: (e) => { if (e.key === "Escape") { e.stopPropagation(); closeSettings(); } } }, parts);
  }

  ctl.onChange(render);
  render();
  return { render, openSettings, closeSettings, destroy: () => ctl.stop?.() };
}

function swap(list, i, j) {
  [list[i], list[j]] = [list[j], list[i]];
}
