// The chart's style sheet. Applied through document.adoptedStyleSheets (no <style>, no style attribute).
export const CSS = `
:root { color-scheme: light dark; }
html, body { margin: 0; height: 100%; }
body { background: var(--surface, Canvas); color: var(--text, CanvasText); font: var(--fs-md, 13px) / 1.4 var(--font-ui, system-ui, sans-serif); }
.g { display: flex; flex-direction: column; height: 100%; --label-w: 200px; --bar: var(--accent-solid, #2563eb); --line: var(--border, color-mix(in srgb, currentColor 18%, transparent)); }
.tb { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; padding: 6px 8px; border-bottom: 1px solid var(--line); }
.tb .seg { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.tb button, .tb select { font: inherit; color: inherit; background: transparent; border: 0; padding: 3px 10px; min-height: 26px; cursor: pointer; }
.tb .seg button + button { border-left: 1px solid var(--line); }
.tb > button, .tb select { border: 1px solid var(--line); border-radius: 6px; }
.tb button[aria-pressed="true"] { background: var(--bar); color: #fff; }
.tb label { display: inline-flex; gap: 4px; align-items: center; }
.tb .help { margin-left: auto; opacity: .65; font-size: .92em; }
:is(.tb button, .tb select, .bar, .tb input):focus-visible { outline: 2px solid var(--accent-on-light, var(--bar)); outline-offset: 1px; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.msg { padding: 24px 16px; text-align: center; opacity: .8; }
.toast { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); background: var(--surface-raised, #222); color: var(--text-on-raised, #fff); padding: 6px 12px; border-radius: 6px; box-shadow: 0 2px 8px #0005; }
.scroll { position: relative; flex: 1; overflow: auto; }
.content { position: relative; min-height: 100%; }
.hd { position: sticky; top: 0; z-index: 4; background: var(--surface, Canvas); border-bottom: 1px solid var(--line); }
.line { display: flex; }
.lab { position: sticky; left: 0; z-index: 3; flex: none; width: var(--label-w); box-sizing: border-box; padding: 0 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: var(--surface, Canvas); border-right: 1px solid var(--line); display: flex; align-items: center; }
.cells { position: relative; flex: none; height: 22px; }
.cell { position: absolute; top: 0; bottom: 0; box-sizing: border-box; padding: 2px 4px; border-left: 1px solid var(--line); overflow: hidden; white-space: nowrap; font-size: .92em; }
.cell.we { background: color-mix(in srgb, currentColor 6%, transparent); }
.grp .lab { font-weight: 600; background: color-mix(in srgb, var(--surface, Canvas) 92%, currentColor); height: 26px; }
.grp .cells { height: 26px; background: color-mix(in srgb, var(--surface, Canvas) 92%, currentColor); }
.row { height: 32px; }
.row .lab { cursor: default; }
.row .lab.done { text-decoration: line-through; opacity: .6; }
.row .lab.dim { padding-left: 18px; }
.track { position: relative; flex: none; height: 32px; background-image: repeating-linear-gradient(to right, transparent 0, transparent calc(var(--cell) - 1px), var(--line) calc(var(--cell) - 1px), var(--line) var(--cell)); }
.bar { position: absolute; top: 6px; height: 20px; box-sizing: border-box; border-radius: 4px; background: var(--bar); touch-action: none; cursor: grab; }
.bar.open { background: linear-gradient(to right, var(--bar) 60%, transparent); border: 1px solid var(--bar); border-right: 0; border-radius: 4px 0 0 4px; }
.bar.milestone { top: 8px; height: 16px; width: 16px !important; background: var(--bar); transform: rotate(45deg) scale(.8); border-radius: 2px; }
.bar.done { opacity: .45; }
.bar.dragging { cursor: grabbing; box-shadow: 0 2px 8px #0005; z-index: 2; }
.bar .hl { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; }
.bar .hl.s { left: 0; } .bar .hl.e { right: 0; }
.today { position: absolute; top: 0; bottom: 0; width: 2px; background: #e5484d; z-index: 2; pointer-events: none; }
@media (max-width: 640px) { .g { --label-w: 110px; } .tb .help { display: none; } .bar .hl { width: 14px; } }
@media (forced-colors: active) { .bar { background: Highlight; forced-color-adjust: none; } .today { background: Mark; } }
`;
