// C-24: `load()` is documented as "Fetches". With a kept answer that is fresh (`staleTime`), a `load()` that first
// moves the source back to it shows that answer and sends nothing; a second `load()` in the same place fetches.
import assert from "node:assert/strict";
import test from "node:test";
import { json } from "../network.mjs";
import { setup } from "./setup.mjs";

test("load() sends a request also when it moves the source back to a kept answer", async () => {
  const asked = [];
  const { fresh, filter } = await setup((request) => {
    asked.push(new URL(request.url).searchParams.get("done"));
    return json([]);
  });
  for (const done of [false, true, false]) {
    filter.done = done;
    await fresh.load();
  }
  assert.deepEqual(asked, ["false", "true", "false"]);
});
