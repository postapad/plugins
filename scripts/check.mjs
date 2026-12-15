// Static check of built bundles: no network APIs outside what the manifest declares, no HTML-string sinks.
// A plugin frame has no network of its own; requests go through the host (net.fetch), so direct network APIs
// are always rejected, and URL literals must be declared in "net" (or be a namespace URI such as SVG's).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DIST, listPlugins, readJson } from "./lib.mjs";

const BANNED = [
  [/\bfetch\s*\(/, "fetch()"], [/\bXMLHttpRequest\b/, "XMLHttpRequest"], [/\bWebSocket\b/, "WebSocket"],
  [/\bEventSource\b/, "EventSource"], [/\bsendBeacon\b/, "sendBeacon"], [/\bimportScripts\s*\(/, "importScripts()"],
  [/\bRTCPeerConnection\b/, "RTCPeerConnection"], [/\bWebTransport\b/, "WebTransport"],
  [/\bimport\s*\(/, "dynamic import()"], [/\beval\s*\(/, "eval()"], [/\bnew\s+Function\s*\(/, "new Function()"],
  [/\.(innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write(ln)?\s*\(|\bsrcdoc\b|\bDOMParser\b|\bcreateContextualFragment\b/, "HTML-string sink"],
];
const NAMESPACE_OK = /^https?:\/\/(www\.w3\.org|w3\.org)\//;
const URL_RE = /\bhttps?:\/\/[^\s"'`<>)\\]+/g;

export function checkBundle(id, source, manifest) {
  const problems = [];
  for (const [re, label] of BANNED) if (re.test(source)) problems.push(`${id}: uses ${label}`);
  const declared = new Set((manifest.net ?? []).map((o) => o.toLowerCase()));
  // Whole-line comments (documentation links) are not network access; code lines are still scanned in full.
  const code = source.split(/\r?\n/).filter((l) => !/^(\/\/|\/\*|\*)/.test(l.trim())).join("\n");
  for (const url of code.match(URL_RE) ?? []) {
    if (NAMESPACE_OK.test(url)) continue;
    let origin;
    try { origin = new URL(url).origin.toLowerCase(); } catch { origin = url; }
    if (!declared.has(origin)) problems.push(`${id}: URL ${url} is not in manifest "net"`);
  }
  return problems;
}

export function checkAll() {
  const problems = [];
  for (const id of listPlugins()) {
    const manifest = readJson(join(DIST, id, "manifest.json"));
    problems.push(...checkBundle(id, readFileSync(join(DIST, id, manifest.main), "utf8"), manifest));
  }
  return problems;
}

import { pathToFileURL } from "node:url";
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problems = checkAll();
  if (problems.length) { console.error(problems.join("\n")); process.exit(1); }
  console.log("bundle check ok");
}
