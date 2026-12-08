// Markdown to nodes for sticky previews: text only, no links, images or HTML. Pure.
import { h } from "./vnode.js";

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(~~[^~]+~~)|(\*[^*\s][^*]*\*)|(!?\[([^\]]*)\]\([^)]*\))/g;

export function inline(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const s = m[0];
    if (m[1]) out.push(h("code", {}, s.slice(1, -1)));
    else if (m[2]) out.push(h("strong", {}, s.slice(2, -2)));
    else if (m[3]) out.push(h("s", {}, s.slice(2, -2)));
    else if (m[4]) out.push(h("em", {}, s.slice(1, -1)));
    else out.push(m[6] ?? "");
    last = m.index + s.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Drops a leading frontmatter block (--- … ---). */
export function stripFrontmatter(text) {
  const t = text.replace(/\r\n?/g, "\n");
  if (!t.startsWith("---\n")) return t;
  const end = t.indexOf("\n---", 3);
  if (end < 0) return t;
  const rest = t.indexOf("\n", end + 1);
  return rest < 0 ? "" : t.slice(rest + 1);
}

function plain(s) {
  return s.replace(/[`*~]/g, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").trim();
}

/**
 * First `maxLines` meaningful lines as nodes. A leading heading that repeats the title is skipped.
 * Lines longer than `maxChars` are cut.
 */
export function previewLines(text, title, maxLines = 6, maxChars = 140) {
  const lines = stripFrontmatter(text).split("\n");
  const out = [];
  let inFence = false;
  let first = true;
  for (const raw of lines) {
    if (out.length >= maxLines) break;
    const line = raw.trimEnd();
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!line.trim()) continue;
    let m;
    if (first) {
      first = false;
      const hm = /^#{1,6}\s+(.*)$/.exec(line);
      if (plain(hm ? hm[1] : line) === plain(title)) continue;
    }
    const cut = (s) => (s.length > maxChars ? s.slice(0, maxChars - 1) + "…" : s);
    if (inFence) out.push(h("p", { class: "ln code" }, cut(line.trim())));
    else if ((m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(line))) {
      const done = m[1] !== " ";
      out.push(h("p", { class: done ? "ln check done" : "ln check" }, h("span", { class: "box", "aria-hidden": "true" }, done ? "☑" : "☐"), ...inline(cut(m[2]))));
    } else if ((m = /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
      out.push(h("p", { class: "ln item" }, h("span", { class: "dot", "aria-hidden": "true" }, "•"), ...inline(cut(m[1]))));
    } else if ((m = /^#{1,6}\s+(.*)$/.exec(line))) out.push(h("p", { class: "ln head" }, ...inline(cut(m[1]))));
    else if ((m = /^>\s?(.*)$/.exec(line))) out.push(h("p", { class: "ln quote" }, ...inline(cut(m[1]))));
    else out.push(h("p", { class: "ln" }, ...inline(cut(line.trim()))));
  }
  return out;
}
