// The plugin's style sheet, applied with a constructable style sheet (no <style> element, no style attribute).

export const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body { font: 14px/1.4 system-ui, -apple-system, "Segoe UI", "Noto Sans KR", sans-serif; background: var(--bg, Canvas); color: var(--text, CanvasText); }
button, select, input { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 2px solid var(--focus, var(--accent, Highlight)); outline-offset: 1px; }
.app { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; border-bottom: 1px solid var(--border, #8884); }
.bar .spacer { flex: 1; }
.btn { min-height: 32px; padding: 3px 12px; border: 1px solid var(--border-control, var(--border, #8886)); border-radius: 6px; background: var(--surface, transparent); }
.btn:hover { background: var(--hover, #8882); }
.btn.primary { background: var(--accent-solid, var(--accent, #2563eb)); color: var(--accent-fg, #fff); border-color: transparent; }
.btn.danger { color: var(--danger-text, #b91c1c); }
.btn[disabled] { opacity: .5; cursor: default; }
.status { padding: 4px 10px; font-size: 12px; color: var(--text-muted, #666); }
.status.err { color: var(--danger-text, #b91c1c); }
.list { flex: 1; min-height: 0; overflow: auto; padding: 10px; display: grid; gap: 10px; align-content: start; }
.state { padding: 24px; color: var(--text-muted, #666); }
.card { border: 1px solid var(--border, #8884); border-radius: 8px; padding: 10px; display: grid; gap: 8px; background: var(--surface, transparent); }
.card .meta { font-size: 12px; color: var(--text-muted, #666); }
.card .text { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 14em; overflow: hidden; }
.card .text.full { max-height: none; }
.card .reason { font-size: 12px; }
.card .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.card .search input[type=text] { flex: 1 1 10em; min-height: 34px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border-control, #8886); background: var(--surface, transparent); }
.card .results { display: flex; flex-direction: column; gap: 4px; margin-top: 6px; align-items: flex-start; }
.card select { min-height: 34px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border-control, #8886); background: var(--surface, transparent); max-width: 100%; flex: 1 1 14em; }
.card .error { color: var(--danger-text, #b91c1c); font-size: 12px; }
.settings { padding: 12px; overflow: auto; flex: 1; }
.settings form, .settings .box { display: grid; gap: 10px; max-width: 560px; margin: 0 auto; }
.settings label.field { display: grid; gap: 3px; }
.settings .small { font-size: 12px; color: var(--text-muted, #666); }
.settings input[type=text], .settings select { min-height: 34px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border-control, #8886); background: var(--surface, transparent); width: 100%; }
.settings .code { font: 600 20px/1.3 ui-monospace, Consolas, monospace; padding: 8px 12px; border: 1px dashed var(--border-strong, #8888); border-radius: 8px; width: fit-content; user-select: all; }
.settings fieldset.box { border: 1px solid var(--border, #8884); border-radius: 8px; padding: 10px; margin: 0 auto 12px; display: grid; gap: 8px; max-width: 560px; }
.settings label.radio { display: flex; gap: 6px; align-items: flex-start; }
.settings .notice { border: 1px solid var(--border-strong, #8888); border-radius: 8px; padding: 8px; display: grid; gap: 8px; }
.settings .error { color: var(--danger-text, #b91c1c); font-size: 13px; }
.state .row { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
.state .small { font-size: 12px; color: var(--text-muted, #666); margin-top: 6px; }
.settings .actions { display: flex; gap: 8px; flex-wrap: wrap; }
.btn.icon { min-width: 32px; padding: 3px 6px; display: inline-flex; align-items: center; justify-content: center; }
.btn.icon.spin svg { animation: tg-spin 1s linear infinite; }
@keyframes tg-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .btn.icon.spin svg { animation: none; } }
.panel { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.tabs { display: flex; gap: 4px; padding: 6px 10px 0; border-bottom: 1px solid var(--border, #8884); }
.tab { min-height: 32px; padding: 3px 12px; border: 0; border-bottom: 2px solid transparent; background: none; color: var(--text-muted, #666); }
.tab[aria-selected=true] { color: var(--text, CanvasText); font-weight: 600; border-bottom-color: var(--accent, #2563eb); }
.history { flex: 1; min-height: 0; padding: 10px; overflow: auto; display: grid; gap: 8px; align-content: start; }
.history .note { font-size: 12px; color: var(--text-muted, #666); }
.card.done { opacity: .75; background: transparent; }
.card.done .tag { font-size: 12px; font-weight: 600; color: var(--text-muted, #666); }
.card.done .text { max-height: 6em; }
.linkbtn { border: 0; background: none; padding: 0; color: var(--accent, #2563eb); text-decoration: underline; text-align: left; }
[hidden] { display: none !important; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
`;

export function applyStyles(doc) {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(CSS);
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
}

/** Host theme tokens become custom properties on the root element (CSSOM, not a style attribute string). */
export function applyTheme(doc, theme) {
  const root = doc.documentElement;
  for (const [name, value] of Object.entries(theme?.tokens ?? {})) {
    if (/^--[A-Za-z0-9_-]+$/.test(name)) root.style.setProperty(name, value);
  }
  root.dataset.theme = theme?.scheme === "dark" ? "dark" : "light";
}
