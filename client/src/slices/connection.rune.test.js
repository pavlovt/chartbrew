import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client, with a server that keeps connections. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { rows: [{ id: 1, name: "Postgres" }, { id: 2, name: "API" }], answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const path = `${url.pathname}${url.search}`;
    const form = request.headers.get("content-type")?.startsWith("multipart/");
    const text = form ? [...(await request.formData()).keys()] : await request.text();
    calls.push({ method: request.method, path, body: form ? text : (text ? JSON.parse(text) : undefined) });
    if (server.answer) return server.answer(request);
    if (url.pathname.endsWith("/test") || url.pathname.endsWith("/test/files")) return json({ ok: false }, { status: 400 });
    if (url.pathname.endsWith("/source-action")) return json([{ id: "p" }]);
    if (url.pathname.endsWith("/files")) return json({ id: 1 });
    if (url.pathname.endsWith("/duplicate")) return json({ id: 4, name: "Copy" });
    const id = Number(url.pathname.split("/")[4]);
    if (request.method === "POST") return json({ id: 3, name: "New" });
    if (request.method === "PUT") return json({ id, name: "Renamed" });
    if (request.method === "DELETE") return json({ removed: true });
    return json(id ? { id, name: "One" } : server.rows);
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const slice = await load(new URL("./connection.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  const stop = follow(() => slice.selectConnections());
  const names = () => slice.selectConnections().map((connection) => connection.name);
  return { slice, calls, server, names, clearVisitor, stop };
}

const paths = (calls) => calls.map(({ method, path }) => `${method} ${path}`);

test("the list is read when asked, once, and each write patches it", async (t) => {
  const { slice, calls, names, stop } = await setup();
  t.after(stop);
  await wait(10);
  assert.deepEqual(calls, []);
  await slice.getTeamConnections.run({ team_id: 7 });
  assert.deepEqual(names(), ["Postgres", "API"]);

  await slice.addConnection.run({ team_id: 7, connection: { name: "New" } });
  await slice.saveConnection.run({ team_id: 7, connection: { id: 1, name: "Renamed" } });
  await slice.getConnection.run({ team_id: 7, connection_id: 2 });
  await slice.duplicateConnection.run({ team_id: 7, connection_id: 2, name: "Copy" });
  await slice.removeConnection.run({ team_id: 7, connection_id: 3, removeDatasets: true });
  await slice.removeConnection.run({ team_id: 7, connection_id: 4 });
  await wait(20);
  assert.deepEqual(names(), ["Renamed", "One"]);
  assert.deepEqual(paths(calls), [
    "GET /team/7/connections",
    "POST /team/7/connections",
    "PUT /team/7/connections/1",
    "GET /team/7/connections/2",
    "POST /team/7/connections/2/duplicate",
    "DELETE /team/7/connections/3?removeDatasets=true",
    "DELETE /team/7/connections/4",
  ]);
  assert.deepEqual(calls[1].body, { name: "New" });
  slice.clearConnections();
  assert.deepEqual(names(), []);
});

test("the tests give the answer whatever its status, and each asks the server", async (t) => {
  const { slice, calls, stop } = await setup();
  t.after(stop);
  const unsaved = await slice.testRequest.run({ team_id: 7, connection: { type: "api" } });
  assert.equal(unsaved.status, 400);
  assert.deepEqual(await unsaved.json(), { ok: false });
  await slice.testSavedConnection.unwrap({ team_id: 7, connection_id: 1 });
  await slice.testSavedConnection.unwrap({ team_id: 7, connection_id: 1 });
  await slice.testRequestWithFiles.run({ team_id: 7, connection: { type: "mysql" }, files: { sslCa: new Blob(["ca"]) } });
  await slice.addFilesToConnection.run({ team_id: 7, connection_id: 1, files: { ca: new Blob(["ca"]) } });
  assert.deepEqual(await slice.runSourceAction.run({ team_id: 7, connection_id: 1, action: "list" }), [{ id: "p" }]);
  assert.deepEqual(paths(calls), [
    "POST /team/7/connections/api/test",
    "GET /team/7/connections/1/test",
    "GET /team/7/connections/1/test",
    "POST /team/7/connections/mysql/test/files",
    "POST /team/7/connections/1/files",
    "POST /team/7/connections/1/source-action",
  ]);
  assert.deepEqual(calls[3].body, ["connection", "sslCa"]);
  assert.deepEqual(calls[4].body, ["ca"]);
  assert.deepEqual(calls[5].body, { action: "list", params: {} });
});

test("a failure keeps the list, and a refused body is the answer where the status was not looked at", async (t) => {
  const { slice, server, names, stop } = await setup();
  t.after(stop);
  await slice.getTeamConnections.run({ team_id: 7 });
  server.answer = () => json({ error: "no" }, { status: 500 });
  assert.deepEqual(await slice.saveConnection.run({ team_id: 7, connection: { id: 1 } }), { error: "no" });
  assert.equal(await slice.duplicateConnection.run({ team_id: 7, connection_id: 1, name: "x" }), undefined);
  await assert.rejects(slice.duplicateConnection.unwrap({ team_id: 7, connection_id: 1, name: "x" }));
  await assert.rejects(slice.getTeamConnections.unwrap({ team_id: 7 }));
  assert.deepEqual(names(), ["Postgres", "API"]);
  server.answer = () => Promise.reject(new TypeError("offline"));
  assert.equal(await slice.addConnection.run({ team_id: 7, connection: {} }), undefined);
  assert.deepEqual(names(), ["Postgres", "API"]);
});

test("another team is asked for again, also after going back", async (t) => {
  const { slice, calls, names, stop } = await setup();
  t.after(stop);
  await slice.getTeamConnections.run({ team_id: 7 });
  slice.clearConnections();
  await slice.getTeamConnections.run({ team_id: 8 });
  slice.clearConnections();
  await slice.getTeamConnections.run({ team_id: 7 });
  assert.deepEqual(names(), ["Postgres", "API"]);
  assert.deepEqual(paths(calls), ["GET /team/7/connections", "GET /team/8/connections", "GET /team/7/connections"]);
});

test("one connection read while the list is loading does not lose the list", async (t) => {
  const { slice, names, stop } = await setup();
  t.after(stop);
  const list = slice.getTeamConnections.run({ team_id: 7 });
  await slice.getConnection.run({ team_id: 7, connection_id: 1 });
  await list;
  await wait(20);
  assert.equal(names().length, 2);
});

test("sign-out empties the list and asks for nothing", async (t) => {
  const { slice, calls, names, clearVisitor, stop } = await setup();
  t.after(stop);
  await slice.getTeamConnections.run({ team_id: 7 });
  clearVisitor();
  await wait(10);
  assert.deepEqual(names(), []);
  assert.equal(calls.length, 1);
});

test("one connection read while the list is loaded again keeps the list, and the load goes on", async (t) => {
  const { slice, server, names, stop } = await setup();
  t.after(stop);
  await slice.getTeamConnections.run({ team_id: 7 });
  server.rows = [...server.rows, { id: 5, name: "Later" }];
  const list = slice.getTeamConnections.run({ team_id: 7 });
  await slice.getConnection.run({ team_id: 7, connection_id: 1 });
  await list;
  await wait(20);
  assert.deepEqual(names(), ["Postgres", "API", "Later"]);
});

test("an answer with no body is a failure, and the list stays", async (t) => {
  const { slice, server, names, stop } = await setup();
  t.after(stop);
  await slice.getTeamConnections.run({ team_id: 7 });
  const empty = [
    () => new Response(null, { status: 204 }),
    () => new Response("", { headers: { "content-type": "application/json", "content-length": "0" } }),
  ];
  for (const answer of empty) {
    server.answer = answer;
    await assert.rejects(slice.getTeamConnections.unwrap({ team_id: 7 }));
    assert.deepEqual(names(), ["Postgres", "API"]);
  }
});
