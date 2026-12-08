// Tiny RPC client for plugins: no dependencies, plain ES module. Import it from your plugin source
// (`import { connect } from "../../../shared/rpc.js"`); the build bundles it into your single main.js.
//
// It speaks the host's message schema over the MessagePort the host passes to `activate(port)`:
//   request   { id, method, params }      response  { id, result } | { id, error: { code, message? } }
//   event     { event, data }             (either direction)
// Ids are positive integers per sender. The host sends `ping` requests; this client answers them with {}.

/** Version of the plugin API this client was written for. */
export const PLUGIN_API = "1.0";

/** Error rejected from `call` when the host answers with an error, or when the port closes first. */
export class RpcError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "RpcError";
    /** One of: unsupported, permission, invalid, too-large, rate-limited, not-found, quota, unavailable, failed, closed. */
    this.code = code;
  }
}

/**
 * Wraps the port from `activate(port)`.
 * - `call(method, params)` returns a promise of the result (rejects with RpcError).
 * - `on(event, fn)` listens to a host event and returns an unsubscribe function.
 * - `handle(method, fn)` answers a host request (for example a command); `fn` may be async.
 * - `emit(event, data)` sends an event to the host.
 * - `hello()` is the first call every plugin makes: `plugin.hello` with the API version.
 * - `close()` closes the port and rejects pending calls.
 */
export function connect(port) {
  let nextId = 1;
  let closed = false;
  const pending = new Map();
  const listeners = new Map();
  const handlers = new Map([["ping", () => ({})]]);

  const onMessage = (e) => {
    const m = e.data;
    if (!m || typeof m !== "object") return;
    if (typeof m.event === "string") {
      for (const fn of listeners.get(m.event) || []) {
        try { fn(m.data); } catch (_) { /* a listener must not break the channel */ }
      }
      return;
    }
    if (typeof m.method === "string" && Number.isInteger(m.id)) {
      answer(m.id, m.method, m.params);
      return;
    }
    if (Number.isInteger(m.id)) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new RpcError(m.error.code || "failed", m.error.message));
      else p.resolve(m.result);
    }
  };

  async function answer(id, method, params) {
    let reply;
    try {
      const h = handlers.get(method);
      if (!h) throw new RpcError("unsupported", method);
      const result = await h(params);
      reply = { id, result: result === undefined ? {} : result };
    } catch (err) {
      const code = err instanceof RpcError ? err.code : "failed";
      reply = { id, error: { code, message: err && err.message ? String(err.message) : code } };
    }
    if (!closed) port.postMessage(reply);
  }

  port.addEventListener("message", onMessage);
  if (port.start) port.start();

  return {
    call(method, params = {}) {
      if (closed) return Promise.reject(new RpcError("closed"));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        port.postMessage({ id, method, params });
      });
    },
    hello(api = PLUGIN_API) {
      return this.call("plugin.hello", { api });
    },
    on(event, fn) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(fn);
      return () => set.delete(fn);
    },
    handle(method, fn) {
      handlers.set(method, fn);
    },
    emit(event, data) {
      if (!closed) port.postMessage({ event, data });
    },
    close() {
      if (closed) return;
      closed = true;
      port.removeEventListener("message", onMessage);
      if (port.close) port.close();
      for (const p of pending.values()) p.reject(new RpcError("closed"));
      pending.clear();
    },
  };
}
