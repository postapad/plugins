// Small DOM helpers shared by the view and the settings page. Elements are built with createElement and textContent only.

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

/** Keydowns the page did not handle go to the host, as the plugin SDK rule says. */
export function forwardable(e) {
  if (e.isComposing || e.keyCode === 229 || e.key === "Process" || e.key === "Dead") return null;
  if (!e.key || e.key.length > 32 || (e.code ?? "").length > 32) return null;
  if (["Control", "Alt", "AltGraph", "Meta", "Shift", "OS", "CapsLock", "Fn"].includes(e.key)) return null;
  const shortcut = e.ctrlKey || e.altKey || e.metaKey || e.key === "Escape" || /^F([1-9]|1[0-2])$/.test(e.key);
  if (!shortcut) return null;
  return { key: e.key, code: e.code ?? "", ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey };
}
