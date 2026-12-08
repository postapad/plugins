// OpenTimestamps anchor plugin entry. The host calls activate(port) once per frame.
// Nothing contacts the network at start-up: stamping and upgrading happen only on a button press.
import { connect } from "../../../shared/rpc.js";

import { makeT } from "./i18n.js";
import { Service } from "./service.js";

const CSS = `
html, body { margin: 0; background: var(--bg, Canvas); color: var(--text, CanvasText); font: 14px/1.4 system-ui, sans-serif; }
main { padding: 12px 14px; max-width: 46rem; }
h1 { font-size: 1.1rem; margin: 0 0 6px; } h2 { font-size: 0.95rem; margin: 16px 0 6px; }
p { margin: 4px 0; } .muted { opacity: 0.75; font-size: 0.9em; } .err { color: var(--danger-text, #b91c1c); }
code { font-family: ui-monospace, monospace; word-break: break-all; }
button { min-height: 30px; padding: 3px 10px; border: 1px solid var(--border-control, #8886); border-radius: 6px; background: var(--surface, transparent); color: inherit; font: inherit; cursor: pointer; margin-right: 6px; }
button.primary { background: var(--accent-solid, var(--accent, #2563eb)); color: var(--accent-fg, #fff); border-color: transparent; }
button:disabled { opacity: 0.5; cursor: default; }
textarea { box-sizing: border-box; width: 100%; min-height: 4.5em; font: 12px ui-monospace, monospace; background: var(--surface, transparent); color: inherit; border: 1px solid var(--border-control, #8886); border-radius: 6px; padding: 6px; }
ul { list-style: none; padding: 0; margin: 0; } li { border: 1px solid var(--border, #8884); border-radius: 6px; padding: 8px; margin: 6px 0; }
:focus-visible { outline: 2px solid var(--focus, var(--accent, Highlight)); outline-offset: 1px; }
`;

function applyTheme(theme) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries((theme && theme.tokens) || {})) {
    if (/^--[A-Za-z0-9_-]+$/.test(name)) root.style.setProperty(name, value);
  }
}

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n[k] = v;
  }
  n.append(...kids);
  return n;
}

const why = (err) => (err && err.message ? String(err.message) : "failed");

export async function activate(port) {
  const client = connect(port);
  const hello = await client.hello();
  const t = makeT(hello.locale);
  const service = new Service(client, hello.net || []);

  const exportHandler = async ({ exporterId }) => {
    if (exporterId !== "proofs") throw new Error("unsupported");
    return { files: await service.exportFiles() };
  };
  client.handle("export.run", exportHandler);

  if (hello.surface.kind !== "view") return;

  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  applyTheme(hello.theme);
  client.on("theme", applyTheme);

  const status = el("p", { role: "status" });
  const headLine = el("p");
  const list = el("ul");
  const area = el("textarea", { spellcheck: false, "aria-label": t("calendars") });
  const stampBtn = el("button", { class: "primary", textContent: t("stamp"), onclick: () => run(stampBtn, "stamping", doStamp) });
  const upBtn = el("button", { textContent: t("upgradeAll"), onclick: () => run(upBtn, "upgrading", () => doUpgrade()) });

  const say = (text, isErr = false) => { status.textContent = text; status.className = isErr ? "err" : ""; };

  async function run(btn, busy, fn) {
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = t(busy);
    try { await fn(); } catch (err) { say(t("error", { why: why(err) }), true); } finally { btn.disabled = false; btn.textContent = label; await refresh().catch(() => {}); }
  }

  async function doStamp() {
    try {
      const r = await service.stamp();
      say(r.existing ? t("already") : t("stamped", { n: r.record.calendars.length }));
    } catch (err) {
      if (err.code === "ledger-off") say(t("ledgerOff"), true);
      else if (err.failed) say(t("noCalendar", { why: err.failed.map((f) => `${f.calendar} ${f.message}`).join("; ") }), true);
      else throw err;
    }
  }

  async function doUpgrade(id) {
    const r = await service.upgrade(id);
    say(r.upgraded ? t("upgradeResult", { u: r.upgraded, c: r.checked }) : t("nothingYet"));
  }

  async function refresh() {
    const head = await service.head().catch(() => null);
    headLine.textContent = head ? `${t("head")}: ${t("headValue", { seq: head.seq, hash: head.hash })}` : t("ledgerOff");
    stampBtn.disabled = !head;
    const records = await service.records();
    list.replaceChildren();
    if (!records.length) list.append(el("li", { class: "muted", textContent: t("none") }));
    for (const r of records) {
      const state = r.heights && r.heights.length ? `${t("complete")} (${t("heightLine", { h: Math.min(...r.heights) })})` : t("pending");
      list.append(el("li", {},
        el("p", {}, `#${r.seq} `, el("code", { textContent: r.hash })),
        el("p", { class: "muted", textContent: `${new Date(r.time).toLocaleString(hello.locale)} · ${state} · ${r.calendars.join(", ")}` }),
        el("button", { textContent: t("upgrade"), disabled: r.status === "complete", onclick: (e) => run(e.currentTarget, "upgrading", () => doUpgrade(r.id)) }),
        el("button", { textContent: t("remove"), onclick: async () => { await service.remove(r.id); await refresh(); } })));
    }
    area.value = (await service.settings()).calendars.join("\n");
  }

  const defaults = () => hello.net || [];
  const saveBtn = el("button", { textContent: t("save"), onclick: () => run(saveBtn, "working", async () => {
    const { rejected } = await service.saveCalendars(area.value.split(/\r?\n/));
    say(rejected.length ? t("dropped", { list: rejected.join(", ") }) : t("saved"), rejected.length > 0);
  }) });
  const resetBtn = el("button", { textContent: t("reset"), onclick: () => run(resetBtn, "working", async () => {
    await service.saveCalendars(defaults());
    say(t("saved"));
  }) });

  document.body.append(el("main", {},
    el("h1", { textContent: t("title") }),
    el("p", { textContent: t("intro") }),
    headLine,
    el("p", {}, stampBtn, upBtn),
    status,
    el("h2", { textContent: t("proofs") }),
    list,
    el("p", { class: "muted", textContent: t("exportHint") }),
    el("p", { class: "muted", textContent: t("noVerify") }),
    el("h2", { textContent: t("calendars") }),
    el("p", { class: "muted", textContent: t("calendarsHelp") }),
    area,
    el("p", {}, saveBtn, resetBtn)));
  await refresh();
}
