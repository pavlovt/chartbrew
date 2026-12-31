// C-6: re-runes takes a `document` for a browser, and torioki wants a `window` too. With a `document`
// alone a bound resource works, and an action that nothing follows has no `pending` and no `error`.
import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./setup.mjs";

test("an action keeps its error where a resource keeps its answer", async () => {
  delete globalThis.window;
  const { add, todos } = await setup((request) => (
    request.method === "POST" ? new Response("Not allowed", { status: 403 }) : Response.json([{ id: 1 }])
  ));
  await todos.load();
  assert.deepEqual(todos.current, [{ id: 1 }]);
  assert.equal(await add.run("Milk"), undefined);
  assert.equal(add.error?.status, 403);
});
