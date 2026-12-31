import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

const CHART = { project_id: 3, chart_id: 5 };
const OTHER = { project_id: 3, chart_id: 6 };

// The rune file over the real client, with a server that keeps alerts. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { rows: [{ id: 1, chart_id: 5, type: "milestone" }], answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = ["POST", "PUT"].includes(request.method) ? await request.json() : undefined;
    calls.push({ method: request.method, path: url.pathname, body });
    if (server.answer) return server.answer();
    const chart = Number(url.pathname.split("/")[4]);
    const id = Number(url.pathname.split("/")[6]);
    if (request.method === "POST") {
      server.rows.push({ ...body, id: 2, chart_id: chart });
      return json(server.rows.at(-1));
    }
    if (request.method === "PUT") return json(Object.assign(server.rows.find((row) => row.id === id), body));
    if (request.method === "DELETE") {
      server.rows = server.rows.filter((row) => row.id !== id);
      return json({ removed: true });
    }
    return json(server.rows.filter((row) => row.chart_id === chart));
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const runes = await load(new URL("./alert.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  // A component that shows the list
  const stop = follow(() => runes.selectAlerts());
  return { calls, server, clearVisitor, stop, ...runes };
}

const types = (list) => list.map((item) => item.type);
const refused = () => new Response("Not allowed", { status: 403 });

test("nothing is asked until the alerts of a chart are asked for, and then once each time", async () => {
  const { calls, getChartAlerts, clearAlerts, selectAlerts, stop } = await setup();
  clearAlerts();
  await wait(10);
  assert.deepEqual(selectAlerts(), []);
  assert.equal(calls.length, 0);
  await getChartAlerts.run(CHART);
  await getChartAlerts.run(CHART);
  await wait(10);
  assert.deepEqual(calls, Array(2).fill({ method: "GET", path: "/project/3/chart/5/alert", body: undefined }));
  assert.deepEqual(types(selectAlerts()), ["milestone"]);
  stop();
});

test("an alert is added, replaced and removed, with no other request", async () => {
  const { calls, getChartAlerts, createAlert, updateAlert, deleteAlert, selectAlerts, stop } = await setup();
  await getChartAlerts.run(CHART);
  calls.length = 0;
  await createAlert.run({ ...CHART, data: { type: "anomaly" } });
  assert.deepEqual(types(selectAlerts()), ["milestone", "anomaly"]);
  await updateAlert.run({ ...CHART, data: { id: 1, type: "threshold_above" } });
  assert.deepEqual(types(selectAlerts()), ["threshold_above", "anomaly"]);
  await deleteAlert.run({ ...CHART, alert_id: 1 });
  await wait(10);
  assert.deepEqual(types(selectAlerts()), ["anomaly"]);
  assert.deepEqual(calls.map((call) => `${call.method} ${call.path}`), [
    "POST /project/3/chart/5/alert",
    "PUT /project/3/chart/5/alert/1",
    "DELETE /project/3/chart/5/alert/1",
  ]);
  stop();
});

test("a failed read or write keeps the list", async () => {
  const { server, getChartAlerts, createAlert, updateAlert, deleteAlert, selectAlerts, stop } = await setup();
  await getChartAlerts.run(CHART);
  server.answer = refused;
  assert.equal(await getChartAlerts.run(CHART), undefined);
  assert.equal(await createAlert.run({ ...CHART, data: { type: "anomaly" } }), undefined);
  assert.equal(await updateAlert.run({ ...CHART, data: { id: 1, type: "anomaly" } }), undefined);
  await assert.rejects(deleteAlert.unwrap({ ...CHART, alert_id: 1 }));
  assert.deepEqual(types(selectAlerts()), ["milestone"]);
  stop();
});

test("a cleared list stays empty when the next chart cannot be loaded, also one that was seen before", async () => {
  const { server, getChartAlerts, clearAlerts, selectAlerts, stop } = await setup();
  await getChartAlerts.run(CHART);
  clearAlerts();
  assert.deepEqual(selectAlerts(), []);
  await getChartAlerts.run(OTHER);
  clearAlerts();
  server.answer = refused;
  await getChartAlerts.run(CHART);
  await wait(10);
  assert.deepEqual(selectAlerts(), []);
  stop();
});

test("clearing while the list loads, and asking again, ends with the list", async () => {
  const { getChartAlerts, clearAlerts, selectAlerts, stop } = await setup();
  getChartAlerts.run(CHART);
  clearAlerts();
  await getChartAlerts.run(CHART);
  await wait(10);
  assert.deepEqual(types(selectAlerts()), ["milestone"]);
  stop();
});

test("sign-out empties the list", async () => {
  const { calls, clearVisitor, getChartAlerts, selectAlerts, stop } = await setup();
  await getChartAlerts.run(CHART);
  clearVisitor();
  await wait(10);
  assert.deepEqual(selectAlerts(), []);
  assert.equal(calls.length, 1);
  stop();
});

// A server that answers a request only when the test says so
async function held(t) {
  const { stop, ...runes } = await setup();
  t.after(stop);
  const calls = [];
  globalThis.fetch = (request) => new Promise((resolve, reject) => {
    calls.push({ method: request.method, answer: (data) => resolve(json(data)), fail: () => reject(new TypeError("Failed to fetch")) });
    request.signal.addEventListener("abort", () => reject(request.signal.reason));
  });
  const next = async () => {
    await wait(5);
    return calls.at(-1);
  };
  return { ...runes, calls, next };
}
const MINE = { id: 9, chart_id: 5, type: "anomaly" };

test("an alert made while the list is loaded again keeps the list, and the load goes on", async (t) => {
  const { createAlert, getChartAlerts, next, calls, selectAlerts } = await held(t);
  const first = getChartAlerts.run(CHART);
  (await next()).answer([{ id: 1, chart_id: 5, type: "milestone" }]);
  await first;
  const list = getChartAlerts.run(CHART);
  const load = await next();
  const made = createAlert.run({ ...CHART, data: {} });
  (await next()).answer(MINE);
  await made;
  assert.deepEqual(types(selectAlerts()), ["milestone", "anomaly"]);
  load.answer([{ id: 1, chart_id: 5, type: "milestone" }, { id: 2, chart_id: 5, type: "threshold_above" }, MINE]);
  await list;
  assert.deepEqual(types(selectAlerts()), ["milestone", "threshold_above", "anomaly"]);
  assert.equal(calls.length, 3);
});

test("an alert made during the first load shows at once, and the list still comes", async (t) => {
  const { createAlert, getChartAlerts, next, selectAlerts } = await held(t);
  const list = getChartAlerts.run(CHART);
  await next();
  const made = createAlert.run({ ...CHART, data: {} });
  (await next()).answer(MINE);
  await made;
  assert.deepEqual(types(selectAlerts()), ["anomaly"]);
  (await next()).answer([{ id: 1, chart_id: 5, type: "milestone" }, MINE]);
  assert.deepEqual(types(await list), ["milestone", "anomaly"]);
  assert.deepEqual(types(selectAlerts()), ["milestone", "anomaly"]);
});

test("an alert made during a first load that then fails is not lost", async (t) => {
  const { createAlert, getChartAlerts, next, selectAlerts } = await held(t);
  const list = getChartAlerts.run(CHART);
  await next();
  const made = createAlert.run({ ...CHART, data: {} });
  (await next()).answer(MINE);
  await made;
  (await next()).fail();
  assert.equal(await list, undefined);
  assert.deepEqual(types(selectAlerts()), ["anomaly"]);
});

test("the alerts of an earlier chart are asked for again, with no component that reads them", async () => {
  const { calls, getChartAlerts, stop } = await setup();
  stop();
  // The resource stops after a tick; a load before that is cut off (C-13).
  await wait(10);
  for (const chart of [CHART, OTHER, CHART]) await getChartAlerts.run(chart);
  assert.deepEqual(calls.map((call) => call.path.split("/")[4]), ["5", "6", "5"]);
});
