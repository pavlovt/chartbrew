// C-21: the table of torioki's `re-runes.md` says of a `query`: "Two accounts in one tab: kept apart by the key of the
// cache". The key does not have the credential of the client: with the token of another user and no sign-out in
// between (another tab changed the cookie), the kept answer of the first user is given.
import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../rune-loader.mjs";

test("the kept answer of one account is not given to the next", async () => {
  const session = { token: "first" };
  globalThis.fetch = async (request) => Response.json({ of: request.headers.get("authorization") });
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => session.token },
  });
  const { api } = await load(new URL("../../src/api.rune.js", import.meta.url));
  const read = () => api("/team", { cache: { staleTime: 60_000 } });
  assert.deepEqual(await read(), { of: "Bearer first" });
  session.token = "second";
  assert.deepEqual(await read(), { of: "Bearer second" });
});
