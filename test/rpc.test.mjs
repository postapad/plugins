// Run with: node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { connect, RpcError } from "../shared/rpc.js";

function pair() {
  const { port1, port2 } = new MessageChannel();
  return { a: port1, b: port2 };
}

test("call resolves with the result and rejects with RpcError", async () => {
  const { a, b } = pair();
  const host = connect(a);
  b.onmessage = (e) => {
    const { id, method } = e.data;
    b.postMessage(method === "ok" ? { id, result: { n: 1 } } : { id, error: { code: "permission", message: "no" } });
  };
  assert.deepEqual(await host.call("ok", {}), { n: 1 });
  await assert.rejects(host.call("bad", {}), (err) => err instanceof RpcError && err.code === "permission");
  host.close(); b.close();
});

test("answers ping, runs handlers, delivers events, rejects after close", async () => {
  const { a, b } = pair();
  const host = connect(a);
  host.handle("command.run", ({ command }) => ({ ran: command }));
  const got = [];
  b.onmessage = (e) => got.push(e.data);
  host.on("x", (d) => got.push({ ev: d }));
  b.postMessage({ id: 1, method: "ping", params: {} });
  b.postMessage({ id: 2, method: "command.run", params: { command: "go" } });
  b.postMessage({ id: 3, method: "nope", params: {} });
  b.postMessage({ event: "x", data: 7 });
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(got.find((m) => m.id === 1), { id: 1, result: {} });
  assert.deepEqual(got.find((m) => m.id === 2), { id: 2, result: { ran: "go" } });
  assert.equal(got.find((m) => m.id === 3).error.code, "unsupported");
  assert.deepEqual(got.find((m) => m.ev !== undefined), { ev: 7 });
  host.close();
  await assert.rejects(host.call("a", {}), (e) => e.code === "closed");
  b.close();
});
