import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client, with a server that keeps saved queries. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { rows: [{ id: 1, summary: "Orders", type: "postgres" }], answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = ["POST", "PUT"].includes(request.method) ? await request.json() : undefined;
    calls.push({ method: request.method, path: `${url.pathname}${url.search}`, token: request.headers.get("authorization"), body });
    if (server.answer) return server.answer(request, body);
    const id = Number(url.pathname.split("/")[4]);
    if (request.method === "POST") server.rows.push({ id: server.rows.length + 1, ...body });
    if (request.method === "PUT") Object.assign(server.rows.find((row) => row.id === id), body);
    if (request.method === "DELETE") server.rows = server.rows.filter((row) => row.id !== id);
    if (request.method === "GET") return json(server.rows.filter((row) => row.type === url.searchParams.get("type")));
    return json(server.rows.find((row) => row.id === id) || server.rows.at(-1) || { removed: true });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const runes = await load(new URL("./savedQuery.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  // A component that shows the list
  const stop = follow(() => runes.selectSavedQueries());
  return { calls, server, clearVisitor, follow, stop, ...runes };
}

const summaries = (list) => list.map((item) => item.summary);
const refused = () => new Response("Not allowed", { status: 403 });

test("nothing is asked until the list is asked for, and then with the team, the type and the token", async () => {
  const { calls, getSavedQueries, selectSavedQueries, stop } = await setup();
  await wait(10);
  assert.deepEqual(selectSavedQueries(), []);
  assert.equal(calls.length, 0);
  const list = await getSavedQueries.run({ team_id: 3, type: "postgres" });
  assert.deepEqual(calls, [{ method: "GET", path: "/team/3/savedQuery?type=postgres", token: "Bearer session", body: undefined }]);
  assert.deepEqual(summaries(list), ["Orders"]);
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders"]);
  stop();
});

test("each time the list is asked for is one request, and a second component makes none", async () => {
  const { calls, follow, getSavedQueries, selectSavedQueries, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  assert.equal(calls.length, 2);
  const stopSecond = follow(() => selectSavedQueries());
  await wait(10);
  stopSecond();
  stop();
  await wait(10);
  const stopThird = follow(() => selectSavedQueries());
  await wait(10);
  assert.equal(calls.length, 2);
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders"]);
  stopThird();
});

test("a list that cannot be loaded keeps what was there, and only unwrap rejects", async () => {
  const { getSavedQueries, selectSavedQueries, server, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  server.answer = refused;
  assert.equal(await getSavedQueries.run({ team_id: 3, type: "postgres" }), undefined);
  await assert.rejects(getSavedQueries.unwrap({ team_id: 3, type: "postgres" }), (error) => error.status === 403);
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders"]);
  // Another type that fails shows the list of before, as the slice did
  await assert.rejects(getSavedQueries.unwrap({ team_id: 3, type: "mysql" }), (error) => error.status === 403);
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders"]);
  stop();
});

test("a saved query is added to the list from the answer, with no request for the list", async () => {
  const { calls, createSavedQuery, getSavedQueries, selectSavedQueries, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  const running = createSavedQuery.unwrap({ team_id: 3, data: { summary: "Refunds", type: "postgres", query: "select 1" } });
  assert.equal(createSavedQuery.pending, true);
  const saved = await running;
  assert.equal(createSavedQuery.pending, false);
  assert.deepEqual(saved, { id: 2, summary: "Refunds", type: "postgres", query: "select 1" });
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders", "Refunds"]);
  await wait(20);
  assert.deepEqual(calls.map((call) => `${call.method} ${call.path}`), ["GET /team/3/savedQuery?type=postgres", "POST /team/3/savedQuery"]);
  assert.deepEqual(calls[1].body, { summary: "Refunds", type: "postgres", query: "select 1" });
  stop();
});

test("a saved query is replaced and removed in the list", async () => {
  const { calls, deleteSavedQuery, getSavedQueries, selectSavedQueries, stop, updateSavedQuery } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  const saved = await updateSavedQuery.run({ team_id: 3, data: { id: 1, summary: "All orders" } });
  assert.equal(saved.summary, "All orders");
  assert.deepEqual(calls[1], { method: "PUT", path: "/team/3/savedQuery/1", token: "Bearer session", body: { id: 1, summary: "All orders" } });
  assert.deepEqual(summaries(selectSavedQueries()), ["All orders"]);
  await deleteSavedQuery.unwrap({ team_id: 3, id: 1 });
  assert.equal(calls[2].method, "DELETE");
  assert.equal(calls[2].path, "/team/3/savedQuery/1");
  assert.deepEqual(selectSavedQueries(), []);
  await wait(20);
  assert.equal(calls.length, 3);
  stop();
});

test("a write that fails leaves the list, gives nothing from run and rejects from unwrap", async () => {
  const { createSavedQuery, deleteSavedQuery, getSavedQueries, selectSavedQueries, server, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  server.answer = refused;
  assert.equal(await createSavedQuery.run({ team_id: 3, data: { summary: "Refunds" } }), undefined);
  assert.equal(createSavedQuery.error.status, 403);
  await assert.rejects(deleteSavedQuery.unwrap({ team_id: 3, id: 1 }), (error) => error.status === 403);
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders"]);
  stop();
});

test("a write that fails while a later one succeeds still rejects from its own unwrap", async () => {
  const { createSavedQuery, getSavedQueries, server, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  server.answer = async (request, body) => {
    if (body.summary !== "slow") return json({ id: 5, ...body });
    await wait(30);
    return refused();
  };
  const first = createSavedQuery.unwrap({ team_id: 3, data: { summary: "slow" } });
  const second = createSavedQuery.unwrap({ team_id: 3, data: { summary: "quick" } });
  assert.equal((await second).summary, "quick");
  await assert.rejects(first, (error) => error.status === 403);
  stop();
});

test("sign-out empties the list and asks for nothing", async () => {
  const { calls, clearVisitor, getSavedQueries, selectSavedQueries, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  clearVisitor();
  assert.deepEqual(selectSavedQueries(), []);
  await wait(20);
  assert.equal(calls.length, 1);
  // The next user asks, and gets an answer of their own
  await getSavedQueries.run({ team_id: 4, type: "postgres" });
  assert.equal(calls[1].path, "/team/4/savedQuery?type=postgres");
  stop();
});

test("a query saved while the list is loaded again keeps the list, and the load goes on", async () => {
  const { createSavedQuery, getSavedQueries, selectSavedQueries, server, stop } = await setup();
  await getSavedQueries.run({ team_id: 3, type: "postgres" });
  server.answer = async (request, body) => {
    if (request.method === "POST") return json({ id: 2, ...body });
    await wait(20);
    return json([{ id: 1, summary: "Orders" }, { id: 2, summary: "Refunds" }, { id: 3, summary: "Later" }]);
  };
  const list = getSavedQueries.run({ team_id: 3, type: "postgres" });
  await createSavedQuery.run({ team_id: 3, data: { summary: "Refunds", type: "postgres" } });
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders", "Refunds"]);
  await list;
  assert.deepEqual(summaries(selectSavedQueries()), ["Orders", "Refunds", "Later"]);
  stop();
});
