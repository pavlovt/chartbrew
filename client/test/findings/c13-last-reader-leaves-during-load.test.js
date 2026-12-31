// C-13: the last reader goes away (its component unmounts) while `load({ throw: true })` runs. The request is
// aborted and the promise resolves with `undefined`: the caller gets neither the data nor a failure.
import assert from "node:assert/strict";
import test from "node:test";
import { json } from "../network.mjs";
import { setup, wait } from "./setup.mjs";

test("a load whose last reader leaves gives the data or rejects", async () => {
  const { follow, todos } = await setup(async (request) => {
    await wait(20);
    request.signal.throwIfAborted();
    return json([{ id: 1 }]);
  });
  const leave = follow(() => todos.current);
  const answer = todos.load({ throw: true });
  await wait(5);
  leave();
  await answer.then((data) => assert.deepEqual(data, [{ id: 1 }]), () => {});
});
