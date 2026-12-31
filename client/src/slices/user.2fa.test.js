import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../test/rune-loader.mjs";

async function setup(response) {
  const calls = [];
  const cookies = [];
  globalThis.fetch = async (request) => {
    calls.push({ url: request.url, body: await request.text() });
    return response;
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "" },
    "../modules/auth": { getAuthToken: () => "", tokenKey: "session" },
    "react-cookies": { default: { save: (...args) => cookies.push(args), remove: () => {} } },
  });
  const slice = await load(new URL("./user.rune.js", import.meta.url));
  return { calls, cookies, ...slice };
}

test("two-factor login sends the password challenge and saves only the session", async () => {
  const { calls, cookies, validate2faLogin, selectUser } = await setup(Response.json({ id: 7, token: "session-token" }));
  await validate2faLogin.unwrap({ user_id: 7, method_id: "app", token: "123456", challenge: "password-proof" });
  assert.equal(calls[0].url, "http://localhost/user/7/2fa/app/login");
  assert.deepEqual(JSON.parse(calls[0].body), { token: "123456", challenge: "password-proof" });
  assert.equal(cookies[0][1], "session-token");
  assert.equal(selectUser().id, 7);
});

test("two-factor errors give a recovery action and do not save a session", async () => {
  const message = "Too many attempts. Wait one minute, then try again.";
  const { cookies, validate2faLogin } = await setup(new Response(message, { status: 429 }));
  await assert.rejects(validate2faLogin.unwrap({ user_id: 7, method_id: "app", token: "123456", challenge: "proof" }), { message });
  assert.equal(cookies.length, 0);
});

test("unexpected server errors do not expose server details", async () => {
  const { validate2faLogin } = await setup(new Response("Internal server trace", { status: 500 }));
  await assert.rejects(
    validate2faLogin.unwrap({ user_id: 7, method_id: "app", token: "123456", challenge: "proof" }),
    { message: "Could not check the code. Try again." },
  );
});
