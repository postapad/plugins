// The Telegram Bot API through the plugin API's brokered net.fetch (contract section 17.1). The token appears only in the
// request path; no error, message or return value built here carries it or the URL.

export const API_ORIGIN = "https://api.telegram.org";
export const TOKEN_RE = /^[0-9]{3,20}:[A-Za-z0-9_-]{30,100}$/;
const dec = new TextDecoder();

export class TelegramError extends Error {
  /**
   * kind: "network" (no answer), "net-off" (the app does not allow the origin), "api" (Telegram answered ok: false).
   * code: the Bot API error_code for "api", else 0. retryAfter: seconds from the body, else 0.
   */
  constructor(kind, { code = 0, retryAfter = 0 } = {}) {
    super(kind === "api" ? `telegram-${code}` : kind);
    this.name = "TelegramError";
    this.kind = kind;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** The trimmed token when it has the shape of a bot token, else null. No request is made for anything else. */
export function tokenShape(text) {
  const t = String(text ?? "").trim();
  return TOKEN_RE.test(t) ? t : null;
}

/** client: the plugin RPC client. Returns { call(method, params) }; a result is the `result` of an ok answer. */
export function makeTelegram(client, token) {
  return {
    async call(method, params = {}) {
      let res;
      try {
        res = await client.call("net.fetch", {
          url: `${API_ORIGIN}/bot${token}/${method}`,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(params),
        });
      } catch (err) {
        // Drop the original error: it could name the URL.
        const c = err && err.code;
        throw new TelegramError(c === "permission" || c === "invalid" ? "net-off" : "network");
      }
      let json = null;
      if (res.body && res.body.length) { try { json = JSON.parse(dec.decode(res.body)); } catch { json = null; } }
      if (json && json.ok === true) return json.result;
      const code = Number(json?.error_code) || res.status || 0;
      const ra = Number(json?.parameters?.retry_after);
      if (!json && res.status >= 200 && res.status < 300) throw new TelegramError("network");
      throw new TelegramError("api", { code, retryAfter: Number.isFinite(ra) && ra > 0 ? ra : 0 });
    },
  };
}
