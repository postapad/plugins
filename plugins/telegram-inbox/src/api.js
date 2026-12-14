// The inbox host's HTTP API (v1) over the plugin API's brokered net.fetch. The token goes only in the
// Authorization header; errors never carry it.

const enc = new TextEncoder();
const dec = new TextDecoder();

export class ApiError extends Error {
  constructor(status, code, retryAfter = 0) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    /** Seconds from Retry-After (429, 503), else 0. */
    this.retryAfter = retryAfter;
  }
}

/** An origin of the form scheme, host and optional port: https, or http for localhost and 127.0.0.1 only; anything else is null. */
export function normalizeOrigin(text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { return null; }
  if (u.username || u.password || u.search || u.hash || (u.pathname !== "/" && u.pathname !== "")) return null;
  if (u.protocol === "https:") return u.origin;
  if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return u.origin;
  return null;
}

export function base64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(text) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

/** client: the plugin RPC client; origin: the granted host origin; token: the device token or null. */
export function makeApi(client, origin, token = null) {
  async function req(method, path, body, auth = true) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (auth && token) headers.Authorization = `Bearer ${token}`;
    const res = await client.call("net.fetch", {
      url: `${origin}/v1/inbox/${path}`, method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let json = null;
    if (res.body && res.body.length) { try { json = JSON.parse(dec.decode(res.body)); } catch { json = null; } }
    if (res.status >= 200 && res.status < 300) return json ?? {};
    const ra = Number(Object.entries(res.headers ?? {}).find(([k]) => k.toLowerCase() === "retry-after")?.[1]);
    throw new ApiError(res.status, json?.error?.code ?? `http-${res.status}`, Number.isFinite(ra) ? ra : 0);
  }
  return {
    info: () => req("GET", "info", undefined, false),
    pair: (deviceKey, deviceName, tokenHash) => req("POST", "pair", { deviceKey, deviceName, tokenHash }, false),
    pairStatus: () => req("GET", "pair"),
    removeDevice: () => req("DELETE", "device"),
    messages: (after, limit = 100) => req("GET", `messages?after=${after}&limit=${limit}`),
    claim: (ids, force = false) => req("POST", "claim", force ? { ids, force: true } : { ids }),
    release: (ids) => req("POST", "release", { ids }),
    ack: (acks) => req("POST", "ack", { acks }),
  };
}
