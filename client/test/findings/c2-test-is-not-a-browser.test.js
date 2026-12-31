// C-2: with no `document` (as in `node --test`) a bound resource keeps nothing, and no switch says "this is a browser".
import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./setup.mjs";

test("a bound resource keeps its answer in a Node test", async () => {
  // What the loader had to define before the libraries load.
  delete globalThis.document;
  delete globalThis.window;
  const { todos } = await setup(() => Response.json([{ id: 1 }]));
  assert.deepEqual(await todos.load(), [{ id: 1 }]);
  assert.deepEqual(todos.current, [{ id: 1 }]);
});
