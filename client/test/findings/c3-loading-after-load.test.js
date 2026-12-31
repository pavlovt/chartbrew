// C-3: after `load()` of a resource that nobody follows, `current` has the answer and `loading` is still true.
import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./setup.mjs";

test("loading is false once load() has answered", async () => {
  const { todos } = await setup(() => Response.json([{ id: 1 }]));
  await todos.load();
  assert.deepEqual(todos.current, [{ id: 1 }]);
  assert.equal(todos.loading, false);
});
