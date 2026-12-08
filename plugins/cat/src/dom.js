// A tiny DOM builder (JSX factory and plain calls). Elements are built with createElement(NS) and text nodes only, so the
// plugin never uses an HTML-string sink (the frame enforces Trusted Types).
const SVG_NS = "http://www.w3.org/2000/svg";
const HTML_TAGS = new Set(["div", "span", "button", "p", "label"]);

function append(parent, child) {
  if (child === null || child === undefined || child === false || child === true) return;
  if (Array.isArray(child)) {
    for (const c of child) append(parent, c);
    return;
  }
  parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
}

export function h(tag, props, ...children) {
  if (typeof tag === "function") return tag({ ...(props ?? {}), children });
  const el = HTML_TAGS.has(tag) ? document.createElement(tag) : document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name === "style" && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) el.style.setProperty(k, String(v));
    } else if (name.startsWith("on") && typeof value === "function") {
      el.addEventListener(name.slice(2).toLowerCase(), value);
    } else {
      el.setAttribute(name, value === true ? "" : String(value));
    }
  }
  for (const c of children) append(el, c);
  return el;
}

/** Replaces the children of `parent` with `children`. */
export function mount(parent, ...children) {
  parent.replaceChildren();
  for (const c of children) append(parent, c);
}
