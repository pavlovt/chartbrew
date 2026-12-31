// C-9: the chartTemplate thunk `getChartTemplate` is dispatched once for each template, at the same time,
// and each `.unwrap()` gives its own answer. `read()` of a resource has one source: every caller gets the last.
import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../rune-loader.mjs";

test("reads that run at the same time each give their own answer", async () => {
  globalThis.fetch = async (request) => Response.json({ done: new URL(request.url).searchParams.get("done") });
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "test-token" },
  });
  const { read } = await load(new URL("../../src/api.rune.js", import.meta.url));
  const { filter, todos } = await load(new URL("./todos.rune.js", import.meta.url));
  const getTodos = read(todos, (done) => { filter.done = done; });

  const answers = await Promise.all([getTodos.unwrap("first"), getTodos.unwrap("second")]);
  assert.deepEqual(answers, [{ done: "first" }, { done: "second" }]);
});
