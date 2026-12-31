import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const cookies = [];
  const server = { answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    calls.push({ method: request.method, path: url.pathname, token: request.headers.get("authorization") });
    if (server.answer) return server.answer();
    if (url.pathname.endsWith("/pin")) return json({ id: 2 });
    if (url.pathname.endsWith("/2fa")) return json([{ id: 1 }]);
    return json({ id: 7, token: "new", PinnedDashboards: [{ id: 1 }] });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "old" },
    "../modules/auth": { getAuthToken: () => "old", tokenKey: "session" },
    "react-cookies": { default: { save: (key, value) => cookies.push(value), remove: () => {} } },
  });
  const slice = await load(new URL("./user.rune.js", import.meta.url));
  return { slice, calls, cookies, server };
}

test("signing in sends no token, the calls of the user do, and the writes patch the user", async () => {
  const { slice, calls, cookies } = await setup();
  await slice.login.unwrap({ email: "a@b.c", password: "x" });
  await slice.pinDashboard.run({ user_id: 7, project_id: 3 });
  await slice.unpinDashboard.run({ user_id: 7, pin_id: 1 });
  await slice.completeTutorial.run({ user_id: 7, tutorial: { a: true } });
  await slice.get2faMethods.run(7);
  assert.deepEqual(slice.selectUser().PinnedDashboards, [{ id: 2 }]);
  assert.deepEqual(slice.selectUser().tutorials, { a: true });
  await slice.remove2faMethod.run({ user_id: 7, method_id: 1, password: "x" });
  assert.deepEqual(slice.selectAuths(), []);
  assert.deepEqual(calls.map(({ token }) => token), [null, "Bearer old", "Bearer old", "Bearer old", "Bearer old", "Bearer old"]);
  assert.deepEqual(cookies, ["new"]);
  assert.equal(slice.selectUserLoading(), false);
});

test("a refused sign-in gives the text of the server and leaves nobody signed in", async () => {
  const { slice, server, cookies } = await setup();
  server.answer = () => json({ error: "Wrong password" }, { status: 401 });
  await assert.rejects(slice.login.unwrap({}), { message: "Wrong password" });
  assert.equal(await slice.relog.run(), undefined);
  assert.deepEqual([slice.selectUser(), cookies], [{}, []]);
});

test("clearUser leaves nothing of the user", async () => {
  const { slice } = await setup();
  await slice.relog.run();
  await slice.get2faMethods.run(7);
  slice.clearUser();
  assert.deepEqual([slice.selectUser(), slice.selectAuths()], [{}, []]);
});

// C-20. As the browser, the server of this test rejects a request that was aborted.
test("an answer that comes after clearUser signs nobody in, and the next user can sign in", async () => {
  const { slice, cookies } = await setup();
  globalThis.fetch = async (request) => {
    await wait(5);
    request.signal.throwIfAborted();
    return json({ id: 7, token: "new" });
  };
  const late = [slice.relog.run(), slice.updateUser.run({ user_id: 7, data: {} }), slice.get2faMethods.run(7)];
  await wait(1);
  slice.clearUser();
  await Promise.all(late);
  assert.deepEqual([slice.selectUser(), slice.selectAuths(), cookies], [{}, [], []]);
  await slice.login.unwrap({});
  assert.deepEqual([slice.selectUser().id, cookies], [7, ["new"]]);
});
