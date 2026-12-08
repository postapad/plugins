// The plugin side of the host protocol (docs/PLUGINS.md section 5) over the MessagePort given to activate().
// Requests {id, method, params}; answers {id, result} or {id, error}; events {event, data}.

export class RpcError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = "RpcError";
    this.code = code;
  }
}

export function connect(port) {
  let nextId = 1;
  let closed = false;
  const pending = new Map();
  const listeners = new Map();
  const onMessage = (event) => {
    const m = event.data;
    if (!m || typeof m !== "object") return;
    if (typeof m.event === "string") {
      for (const l of listeners.get(m.event) ?? []) l(m.data);
    } else if (typeof m.method === "string") {
      // The host only asks us for liveness; every other request is unsupported.
      port.postMessage(m.method === "ping" ? { id: m.id, result: {} } : { id: m.id, error: { code: "unsupported" } });
    } else if (pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new RpcError(m.error.code, m.error.message));
      else p.resolve(m.result);
    }
  };
  port.addEventListener("message", onMessage);
  port.start?.();
  return {
    call(method, params) {
      if (closed) return Promise.reject(new RpcError("closed"));
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        port.postMessage({ id, method, params });
      });
    },
    on(event, listener) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, (set = new Set()));
      set.add(listener);
      return () => set.delete(listener);
    },
    emit(event, data) {
      if (!closed) port.postMessage({ event, data });
    },
    close() {
      closed = true;
      port.removeEventListener("message", onMessage);
      for (const p of pending.values()) p.reject(new RpcError("closed"));
      pending.clear();
    },
  };
}
