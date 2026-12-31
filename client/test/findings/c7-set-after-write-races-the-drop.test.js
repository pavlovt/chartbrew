// C-7: a write whose answer is the new list. `todos.set(...)` after `await api.post(...)` comes after the
// drop of that write has made the resource ask again: the GET is sent, and aborted by the `set()`.
import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../rune-loader.mjs";
import { wait } from "./setup.mjs";

// An answer whose body comes a moment after its status, as over a network.
const later = (data) => new Response(new ReadableStream({
  async start(controller) {
    await wait(5);
    controller.enqueue(new TextEncoder().encode(JSON.stringify(data)));
    controller.close();
  },
}), { headers: { "content-type": "application/json" } });

test("set() after a write leaves no request for the list", async () => {
  const sent = [];
  globalThis.fetch = async (request) => {
    const call = { method: request.method, aborted: false };
    sent.push(call);
    request.signal.addEventListener("abort", () => { call.aborted = true; });
    return request.method === "POST" ? later({ id: 2 }) : later([{ id: 1 }]);
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "test-token" },
  });
  const { api } = await load(new URL("../../src/api.rune.js", import.meta.url));
  const { todos } = await load(new URL("./todos.rune.js", import.meta.url));
  const { follow } = await load(new URL("../follow.rune.js", import.meta.url));
  const stop = follow(() => todos.current);
  await wait(30);
  const made = await api.post("/todos", { title: "Milk" });
  todos.set([...todos.current, made]);
  await wait(30);
  assert.deepEqual(todos.current, [{ id: 1 }, { id: 2 }]);
  assert.deepEqual(sent, [{ method: "GET", aborted: false }, { method: "POST", aborted: false }]);
  stop();
});
