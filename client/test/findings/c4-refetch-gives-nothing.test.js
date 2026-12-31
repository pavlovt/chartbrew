// C-4: the docs say of `refetch()` "The promise ends with the answer". It gives `undefined`.
import assert from "node:assert/strict";
import test from "node:test";
import { setup, wait } from "./setup.mjs";

test("refetch() gives the answer", async () => {
  const { follow, todos } = await setup(() => Response.json([{ id: 1 }]));
  const stop = follow(() => todos.current);
  await wait(20);
  assert.deepEqual(todos.current, [{ id: 1 }]);
  assert.deepEqual(await todos.refetch(), [{ id: 1 }]);
  stop();
});
