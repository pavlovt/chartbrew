// C-25: torioki calls `AbortSignal.any` (Safari 17.4, Chrome 116, Firefox 124) for a call with a `timeout` and for a
// query with a `signal`. Vite's default build goes back to Chrome 111, where such a call throws.
import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "torioki";
import { json } from "../network.mjs";

test("a call with a timeout works in a browser without AbortSignal.any", async () => {
  const { any } = AbortSignal;
  AbortSignal.any = undefined;
  try {
    globalThis.fetch = async () => json({ ok: true });
    const api = createClient({ baseURL: "http://localhost", timeout: 1000 });
    assert.deepEqual(await api("/todos"), { ok: true });
  } finally {
    AbortSignal.any = any;
  }
});
