// C-10: a reducer's patch of a list that loads at that moment. `set()` drops the load, so the list
// is left with the patch alone.
import assert from "node:assert/strict";
import test from "node:test";
import { setup, wait } from "./setup.mjs";

test("a patch while the list loads keeps the load", async () => {
  const { follow, todos } = await setup(async () => {
    await wait(20);
    return new Response(JSON.stringify([{ id: 1 }, { id: 2 }]), { headers: { "content-type": "application/json" } });
  });
  const stop = follow(() => todos.current);
  await wait(5);
  todos.set([{ id: 2 }]);
  await wait(40);
  assert.deepEqual(todos.current, [{ id: 1 }, { id: 2 }]);
  stop();
});
