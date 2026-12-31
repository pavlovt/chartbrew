// C-19: `responseType: "json"` takes an answer with no body for an answer, and a list becomes `undefined`.
// `response.json()` fails on it.
import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "torioki";

test("a client whose answers are all JSON refuses an empty one", async () => {
  const fetch = async () => new Response("", { headers: { "content-type": "application/json" } });
  const api = createClient({ baseURL: "http://localhost", responseType: "json", fetch });
  await assert.rejects(api("/todos"));
});
