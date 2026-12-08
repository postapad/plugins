// Tiny node tree: h() builds plain objects, mount() turns them into DOM with createElement only.
export function h(tag, props, ...children) {
  const flat = children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false);
  return { tag, props: props ?? {}, children: flat.map((c) => (typeof c === "object" ? c : String(c))) };
}

export function mount(node, doc) {
  if (typeof node === "string") return doc.createTextNode(node);
  const el = doc.createElement(node.tag);
  for (const [key, value] of Object.entries(node.props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith("on") && typeof value === "function") el.addEventListener(key.slice(2), value);
    else if (key === "class") el.className = String(value);
    else if (key === "style") for (const [name, v] of Object.entries(value)) el.style.setProperty(name, String(v));
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of node.children) el.append(mount(child, doc));
  if (node.tag === "select" && node.props.value !== undefined) el.value = String(node.props.value);
  return el;
}

/** All nodes (depth first) for which pred(node) is true. Used by tests. */
export function findAll(node, pred, out = []) {
  if (typeof node === "string") return out;
  if (pred(node)) out.push(node);
  for (const c of node.children) findAll(c, pred, out);
  return out;
}

export function textOf(node) {
  return typeof node === "string" ? node : node.children.map(textOf).join("");
}
