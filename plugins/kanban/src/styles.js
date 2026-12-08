// The plugin's style sheet, applied with a constructable style sheet (no <style> element, no style attribute).
// Colours come from the host theme tokens with fallbacks, so the board follows light, dark and accent.

export const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", "Noto Sans KR", sans-serif;
  background: var(--bg, Canvas); color: var(--text, CanvasText);
}
button, select, input { font: inherit; color: inherit; }
button { cursor: pointer; }
:focus-visible { outline: 2px solid var(--focus, var(--accent, Highlight)); outline-offset: 1px; }
.app { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 10px; border-bottom: 1px solid var(--border, #8884); }
.bar select, .bar button, .btn {
  min-height: 32px; padding: 3px 10px; border: 1px solid var(--border-control, var(--border, #8886));
  border-radius: 6px; background: var(--surface, transparent);
}
.bar select { max-width: 50%; }
.bar .spacer { flex: 1; }
.btn:hover, .bar button:hover { background: var(--hover, #8882); }
.btn.primary { background: var(--accent-solid, var(--accent, #2563eb)); color: var(--accent-fg, #fff); border-color: transparent; }
.btn.danger { color: var(--danger-text, #b91c1c); }
.board {
  flex: 1; min-height: 0; display: flex; gap: 10px; padding: 10px; overflow: auto hidden;
  scroll-snap-type: x proximity; align-items: flex-start;
}
.col {
  flex: 0 0 260px; max-height: 100%; display: flex; flex-direction: column; scroll-snap-align: start;
  background: var(--surface-2, #8881); border: 1px solid var(--border, #8884); border-radius: 8px;
}
.col.drop-target { outline: 2px dashed var(--accent, Highlight); outline-offset: -2px; }
.col-head { display: flex; align-items: center; gap: 6px; padding: 6px 8px; }
.col-head .name { flex: 1; text-align: start; font-weight: 600; background: none; border: 0; padding: 4px 0; min-height: 32px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.col-head .count { color: var(--text-muted, #666); font-size: 12px; }
.col-head .add { width: 32px; height: 32px; border-radius: 6px; border: 1px solid transparent; background: none; font-size: 18px; line-height: 1; }
.col-head .add:hover { background: var(--hover, #8882); }
.cards { list-style: none; margin: 0; padding: 4px 8px 8px; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; min-height: 36px; }
.col.collapsed .cards, .col.collapsed .adder { display: none; }
.card {
  position: relative; padding: 8px 34px 8px 10px; border-radius: 6px; background: var(--surface-raised, var(--surface, Canvas));
  border: 1px solid var(--border, #8884); border-inline-start: 4px solid var(--border-strong, #8886);
  box-shadow: var(--shadow-sm, none); touch-action: pan-x pan-y; user-select: none; -webkit-user-select: none; cursor: grab;
}
.card.dragging { opacity: 0.35; }
.card.pending { opacity: 0.7; }
.card.resolved .text { text-decoration: line-through; color: var(--text-muted, #666); }
.card .text { overflow-wrap: anywhere; }
.card .meta { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; font-size: 12px; color: var(--text-muted, #666); }
.chip { padding: 0 6px; border-radius: 10px; background: var(--surface-3, #8882); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card .menu-btn { position: absolute; top: 2px; inset-inline-end: 2px; width: 30px; height: 30px; border: 0; border-radius: 6px; background: none; }
.card .menu-btn:hover { background: var(--hover, #8882); }
.ghost { position: fixed; left: 0; top: 0; z-index: 50; pointer-events: none; opacity: 0.92; box-shadow: var(--shadow-md, 0 4px 12px #0004); }
.placeholder { height: 36px; border: 2px dashed var(--accent, Highlight); border-radius: 6px; list-style: none; }
.empty { color: var(--text-muted, #666); font-size: 12px; padding: 4px 2px; }
.adder { padding: 0 8px 8px; }
.adder input { width: 100%; min-height: 34px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border-control, #8886); background: var(--surface, transparent); }
.menu { position: fixed; z-index: 60; min-width: 160px; max-width: 90vw; padding: 4px; border-radius: 8px; background: var(--surface-raised, Canvas); border: 1px solid var(--border-strong, #8888); box-shadow: var(--shadow-md, 0 4px 12px #0004); }
.menu .head { padding: 4px 8px; font-size: 12px; color: var(--text-muted, #666); }
.menu button { display: block; width: 100%; text-align: start; min-height: 36px; padding: 4px 10px; border: 0; border-radius: 6px; background: none; }
.menu button:hover, .menu button:focus-visible { background: var(--hover, #8882); }
.menu button[aria-checked="true"] { font-weight: 600; }
.toast { position: fixed; inset-inline: 10px; bottom: 10px; z-index: 70; width: fit-content; max-width: calc(100% - 20px); margin-inline: auto; padding: 8px 14px; border-radius: 8px; background: var(--toast-bg, #222); color: var(--toast-fg, #fff); }
.toast[hidden], .settings[hidden] { display: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.hint { padding: 2px 10px 8px; font-size: 12px; color: var(--text-muted, #666); }
.state { padding: 24px; color: var(--text-muted, #666); }
.settings { position: absolute; inset: 0; z-index: 40; overflow: auto; padding: 12px; background: var(--bg, Canvas); }
.settings form { display: grid; gap: 10px; max-width: 560px; margin: 0 auto; }
.settings label.field { display: grid; gap: 3px; }
.settings .small { font-size: 12px; color: var(--text-muted, #666); }
.settings input[type=text], .settings select { min-height: 34px; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border-control, #8886); background: var(--surface, transparent); width: 100%; }
.settings .row { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; align-items: center; }
.settings .row .tools { display: flex; gap: 4px; align-items: center; }
.settings .actions { display: flex; gap: 8px; flex-wrap: wrap; }
.settings fieldset { border: 1px solid var(--border, #8884); border-radius: 8px; display: grid; gap: 8px; }
@media (max-width: 640px) {
  .board { scroll-snap-type: x mandatory; padding: 8px; gap: 8px; scroll-padding-inline: 8px; }
  .col { flex-basis: 86%; }
  .hint { display: none; }
  .settings .row { grid-template-columns: 1fr 1fr; }
  .bar select { max-width: 100%; flex: 1 1 100%; }
}
@media (prefers-reduced-motion: no-preference) { .board { scroll-behavior: smooth; } }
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

export const COLORS = {
  red: "#dc2626", orange: "#ea580c", yellow: "#ca8a04", green: "#16a34a", teal: "#0d9488", blue: "#2563eb",
  indigo: "#4f46e5", purple: "#9333ea", pink: "#db2777", gray: "#6b7280", grey: "#6b7280", brown: "#92400e",
};
