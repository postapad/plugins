// Style rules, installed as an adopted style sheet (frames refuse style attributes and <style> elements).
export const CSS = `
:root { color-scheme: light dark; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { font: 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; background: var(--wall-bg); color: var(--wall-fg); -webkit-text-size-adjust: 100%; }
#wall { min-height: 100%; padding: 0 12px calc(24px + env(safe-area-inset-bottom)); }
.bar { position: sticky; top: 0; z-index: 2; display: flex; gap: 8px; align-items: center; padding: 10px 0; background: var(--wall-bg); }
.bar label { font-size: 13px; opacity: 0.75; }
.bar select { flex: 1; min-width: 0; min-height: 44px; font: inherit; padding: 0 10px; border-radius: 10px; border: 1px solid var(--wall-line); background: var(--wall-card); color: var(--wall-fg); }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 12px; align-items: start; }
.sticky { position: relative; display: block; width: 100%; min-height: 96px; max-height: 260px; overflow: hidden; padding: 12px; text-align: left; font: inherit; color: var(--sb-fg); background: var(--sb-bg); border: 0; box-shadow: 0 1px 3px rgba(0,0,0,0.25); cursor: pointer; touch-action: pan-y; -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; border-radius: 4px; }
.sticky:focus-visible { outline: 3px solid var(--wall-accent); outline-offset: 2px; }
.sticky.rounded { border-radius: 18px; }
.sticky.circle { aspect-ratio: 1 / 1; max-height: none; border-radius: 50%; padding: 22px 18px; text-align: center; }
.sticky.circle .ln { justify-content: center; }
.sticky h2 { margin: 0 0 6px; font-size: 16px; line-height: 1.25; font-weight: 700; overflow-wrap: anywhere; }
.pin { position: absolute; top: 6px; right: 8px; font-size: 13px; opacity: 0.7; }
.ln { margin: 0 0 3px; font-size: 13px; line-height: 1.35; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.ln.check, .ln.item { display: block; }
.ln .box, .ln .dot { display: inline-block; width: 1.3em; }
.ln.done { text-decoration: line-through; opacity: 0.7; }
.ln.head { font-weight: 700; }
.ln.quote { font-style: italic; opacity: 0.85; }
.ln.code, .ln code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 12px; }
.sticky.circle .ln { font-size: 12px; }
.msg { padding: 32px 8px; text-align: center; opacity: 0.8; }
.toast { position: fixed; left: 12px; right: 12px; bottom: calc(12px + env(safe-area-inset-bottom)); z-index: 5; padding: 12px 14px; border-radius: 12px; background: #222; color: #fff; font-size: 14px; }
.backdrop { position: fixed; inset: 0; z-index: 3; background: rgba(0,0,0,0.4); }
.sheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 4; padding: 16px 16px calc(16px + env(safe-area-inset-bottom)); border-radius: 18px 18px 0 0; background: var(--wall-card); color: var(--wall-fg); box-shadow: 0 -4px 20px rgba(0,0,0,0.3); max-height: 80%; overflow: auto; }
.sheet h3 { margin: 0 0 8px; font-size: 15px; overflow-wrap: anywhere; }
.sheet button.act { display: block; width: 100%; min-height: 48px; padding: 0 12px; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-top: 1px solid var(--wall-line); cursor: pointer; }
.sheet button.act:disabled { opacity: 0.4; }
.swatches { display: flex; flex-wrap: wrap; gap: 10px; padding: 10px 0; }
.swatch { width: 44px; height: 44px; border-radius: 50%; border: 2px solid var(--wall-line); background: var(--sb-bg); cursor: pointer; }
.swatch[aria-pressed="true"] { border-color: var(--wall-accent); border-width: 3px; }
@media (prefers-reduced-motion: no-preference) { .sticky { transition: transform 0.1s; } .sticky:active { transform: scale(0.97); } }
`;

export const SCHEMES = {
  light: { "--wall-bg": "#f4f2ec", "--wall-fg": "#1d1d1f", "--wall-card": "#ffffff", "--wall-line": "#d2d0c8", "--wall-accent": "#1a56c4" },
  dark: { "--wall-bg": "#17181b", "--wall-fg": "#f2f2f2", "--wall-card": "#26282c", "--wall-line": "#3d4046", "--wall-accent": "#7aa7ff" },
};
