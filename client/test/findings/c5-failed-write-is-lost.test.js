// C-5: `run()` of an action never rejects, and `error` is the one of the run that started last. So the
// caller of a write that failed while a later one ran cannot learn that it failed: `.unwrap()` has no counterpart.
import assert from "node:assert/strict";
import test from "node:test";
import { setup, wait } from "./setup.mjs";

test("the caller of a failed write learns of it", async () => {
  const { add } = await setup(async (request) => {
    const { title } = await request.json();
    if (title !== "slow") return Response.json({ id: 2, title });
    await wait(30);
    return new Response("Not allowed", { status: 403 });
  });
  const first = add.run("slow");
  const second = add.run("quick");
  assert.deepEqual(await second, { id: 2, title: "quick" });
  const answer = await first;
  assert.ok(answer !== undefined || add.error !== undefined, "the first write failed, and nothing says so");
});
