import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../test/rune-loader.mjs";

async function setup() {
  const calls = [];
  const session = { token: "first" };
  globalThis.fetch = async (request) => {
    calls.push({ url: request.url, accept: request.headers.get("accept"), authorization: request.headers.get("authorization") });
    return Response.json({ ok: true });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost:4019" },
    "./modules/auth": { getAuthToken: () => session.token },
  });
  return { calls, session, ...await load(new URL("./api.rune.js", import.meta.url)) };
}

test("a call goes to the API host with the token of the moment", async () => {
  const { api, calls, session } = await setup();
  assert.deepEqual(await api("/team/1/savedQuery", { query: { type: "postgres" } }), { ok: true });
  session.token = "renewed";
  await api.post("/team/1/savedQuery", { summary: "Orders" });
  assert.deepEqual(calls, [
    { url: "http://localhost:4019/team/1/savedQuery?type=postgres", accept: "application/json", authorization: "Bearer first" },
    { url: "http://localhost:4019/team/1/savedQuery", accept: "application/json", authorization: "Bearer renewed" },
  ]);
});

test("a failed call throws with the status", async () => {
  const { api } = await setup();
  globalThis.fetch = async () => new Response("Not allowed", { status: 403 });
  await assert.rejects(api("/team/1/savedQuery"), (error) => error.status === 403);
});

test("a page of HTML with the status 200 is a failure, as it was for response.json()", async () => {
  const { api } = await setup();
  globalThis.fetch = async () => new Response("<html></html>", { headers: { "content-type": "text/html" } });
  await assert.rejects(api("/team/1/savedQuery"), (error) => error.kind === "parse" && error.status === 200);
});

test("in a browser without AbortSignal.any a call is sent, and sign-out still ends it", async () => {
  const { api, clearVisitor } = await setup();
  const { any } = AbortSignal;
  AbortSignal.any = undefined;
  try {
    assert.deepEqual(await api("/team"), { ok: true });
    globalThis.fetch = (request) => new Promise((resolve, reject) => {
      if (request.signal.aborted) reject(request.signal.reason);
      else request.signal.addEventListener("abort", () => reject(request.signal.reason));
    });
    const sent = api("/user");
    await new Promise((resolve) => setTimeout(resolve, 10));
    clearVisitor();
    await assert.rejects(sent);
  } finally {
    AbortSignal.any = any;
  }
});
