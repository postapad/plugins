// The command grammar of the messenger inbox contract, section 6 (grammar version 1). Pure functions, no DOM.
// The Rust bot core implements the same grammar; both run test/fixtures/commands.json.

const NAMES = new Set(["add", "new", "pair", "unpair", "start", "help"]);
const HEADER_RE = /^\/([A-Za-z0-9_]{1,32})(?:@([A-Za-z0-9_]+))?(?=$|[ \t\r\n])/;
const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;
const blank = (s) => /^\p{White_Space}*$/u.test(s);
const trimHT = (s) => s.replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");

/** The header of a command text, or null when the text is not a command (6.1). */
function readHeader(text, botUsername) {
  const m = HEADER_RE.exec(text);
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (!NAMES.has(name)) return null;
  if (m[2] !== undefined && m[2].toLowerCase() !== String(botUsername ?? "").toLowerCase()) return null;
  const lf = text.indexOf("\n");
  let line = lf < 0 ? text : text.slice(0, lf);
  if (lf >= 0 && line.endsWith("\r")) line = line.slice(0, -1);
  return { name, arg: trimHT(line.slice(m[0].length)), body: lf < 0 ? "" : text.slice(lf + 1) };
}

/** Splits the argument of /add and /new into a group and the rest (6.3). `group` is undefined (none), "" (root), a path, or false (bad). */
function splitGroup(arg) {
  let at = -1;
  for (let i = 0; i < arg.length; i++) {
    if (arg[i] === "/" && (i === arg.length - 1 || arg[i + 1] === " " || arg[i + 1] === "\t")) { at = i; break; }
  }
  if (at < 0) return { group: undefined, rest: arg };
  const raw = arg.slice(0, at);
  const rest = trimHT(arg.slice(at + 1));
  if (raw === "") return { group: "", rest };
  const parts = raw.split("/").map(trimHT);
  if (parts.some((p) => p === "" || p === "." || p === "..")) return { group: false, rest };
  return { group: parts.join("/"), rest };
}

/** The pairing code of a /pair argument (6.6), 8 characters, or null. */
export function normalizeCode(arg) {
  const s = String(arg ?? "").replace(/[- ]/g, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
  return CODE_RE.test(s) ? s : null;
}

/** The target a reply inherits from the bot message's code line (6.5): header only, no empty-body rule. */
function targetOfCode(code) {
  if (typeof code !== "string") return null;
  const h = readHeader(code, null) ?? readHeaderAnyBot(code);
  if (!h) return null;
  if (h.name !== "add" && h.name !== "new") return null;
  const g = splitGroup(h.arg);
  if (g.group === false) return null;
  if (h.name === "add") return g.rest ? { group: g.group ?? null, note: g.rest } : null;
  return g.rest ? { group: g.group ?? "", note: g.rest } : null;
}

// The code line is the bot's own text, so an @botname in it is not checked.
function readHeaderAnyBot(text) {
  const m = HEADER_RE.exec(text);
  return m ? readHeader(text, m[2] ?? "") : null;
}

/**
 * Parses a message text. `opts.botUsername`: the bot's name for @botname. `opts.replyCode`: undefined when the message is
 * not a reply to the bot, null for a reply without a code entity, else the entity's text.
 */
export function parseCommand(text, opts = {}) {
  const h = readHeader(String(text), opts.botUsername);
  if (!h) {
    if (blank(text)) return { kind: "error", code: "empty" };
    if (opts.replyCode !== undefined) return { kind: "reply", target: targetOfCode(opts.replyCode), body: text };
    return { kind: "plain", body: text };
  }
  if (h.name === "pair") return { kind: "pair", code: normalizeCode(h.arg) };
  if (h.name === "unpair") return { kind: "unpair", arg: h.arg || null };
  if (h.name === "start" || h.name === "help") return { kind: "help" };
  const g = splitGroup(h.arg);
  const plain = (notice) => (blank(h.body) ? { kind: "error", code: "empty" } : { kind: "plain", body: h.body, notice });
  if (g.group === false) return plain("bad-group");
  if (h.name === "add") {
    if (!g.rest) return plain("missing-target");
    if (blank(h.body)) return { kind: "error", code: "empty" };
    return { kind: "add", target: { group: g.group ?? null, note: g.rest }, body: h.body };
  }
  const title = g.rest || null;
  if (title === null && blank(h.body)) return { kind: "error", code: "empty" };
  return { kind: "new", group: g.group === undefined || g.group === "" ? null : g.group, title, body: h.body };
}

const awkward = (s) => /\/[ \t]/.test(s) || s.endsWith("/");

/** The one-line canonical form of an add or new result (6.4), or null when there is none. */
export function canonicalLine(cmd) {
  if (cmd?.kind === "add") {
    const { group, note } = cmd.target;
    if (group === null || group === undefined) return awkward(note) ? null : `/add ${note}`;
    return group === "" ? `/add / ${note}` : `/add ${group}/ ${note}`;
  }
  if (cmd?.kind === "new") {
    if (cmd.group === null || cmd.group === undefined) {
      if (!cmd.title) return "/new";
      return awkward(cmd.title) ? `/new / ${cmd.title}` : `/new ${cmd.title}`;
    }
    return cmd.title ? `/new ${cmd.group}/ ${cmd.title}` : `/new ${cmd.group}/`;
  }
  return null;
}
