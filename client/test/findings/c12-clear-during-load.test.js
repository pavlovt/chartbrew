// C-12: a sign-out while `load({ throw: true })` runs, on a resource of `keyed` or any other. The promise
// resolves with `undefined`: the caller gets neither the data nor a failure.
import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../rune-loader.mjs";
import { wait } from "./setup.mjs";

test("a load that a sign-out cuts off gives the data or rejects", async () => {
  globalThis.fetch = async () => {
    await wait(20);
    return Response.json({ slug: "sprint" });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "test-token" },
  });
  const { clearVisitor } = await load(new URL("../../src/api.rune.js", import.meta.url));
  const { templateOf } = await load(new URL("./templates.rune.js", import.meta.url));

  const answer = templateOf.of("sprint").load({ throw: true });
  await wait(5);
  clearVisitor();
  await answer.then((data) => assert.deepEqual(data, { slug: "sprint" }), () => {});
});
