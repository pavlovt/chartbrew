import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

const chart = (id, more) => ({
  id, name: `Chart ${id}`, configurationVersion: 1, ChartDatasetConfigs: [{ id: "a" }, { id: "b" }], ...more,
});
const freeze = (value) => {
  if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};

// The rune files over the real client. A request waits in `calls` until the test answers it. The list is
// frozen: a change in place throws.
async function setup() {
  const calls = [];
  globalThis.fetch = async (input, options) => {
    const request = new Request(input, options);
    const { pathname, search } = new URL(request.url);
    const deferred = Promise.withResolvers();
    const call = { line: `${request.method} ${pathname}${search}`, headers: request.headers, answer: async (data, init) => {
      deferred.resolve(json(data, init));
      await wait(10);
    } };
    calls.push(call);
    const text = await request.text();
    call.body = text ? JSON.parse(text) : undefined;
    return deferred.promise;
  };
  const auth = { token: "session", getAuthToken: () => auth.token };
  const settings = { API_HOST: "http://localhost" };
  const load = loader({
    "./config/settings": settings, "../config/settings": settings, "./modules/auth": auth, "../modules/auth": auth,
  });
  const at = (path) => load(new URL(path, import.meta.url));
  const slice = {
    ...await at("./chart.rune.js"), ...await at("./chartData.rune.js"),
    ...await at("./chartDatasets.rune.js"), ...await at("./chartSharing.rune.js"),
  };
  const { clearVisitor } = await at("../api.rune.js");
  slice.setCharts(freeze([chart(1), chart(2)]));
  return { slice, calls, auth, clearVisitor };
}

const one = { project_id: 7, chart_id: 1 };

test("the saves of a chart wait for each other and use the version of the one before", async () => {
  const { slice, calls } = await setup();
  const { updateChart, createCdc, removeCdc, selectChart, selectChartsLoading } = slice;
  updateChart.run({ ...one, data: { name: "First" } });
  assert.equal(selectChartsLoading(), true);
  createCdc.run({ ...one, data: { dataset_id: 3 } });
  const other = updateChart.unwrap({ ...one, chart_id: 2, data: { name: "Other" }, justUpdates: true });
  await wait(5);
  assert.deepEqual(calls.map((call) => call.line), ["PUT /project/7/chart/1", "PUT /project/7/chart/2?justUpdates=true"]);
  assert.equal(calls[0].body.expectedVersion, 1);
  assert.ok(calls[0].body.operationId);
  await calls[0].answer({ id: 1, name: "First", configurationVersion: 5 });
  assert.equal(calls[2].line, "POST /project/7/chart/1/chart-dataset-config");
  assert.equal(calls[2].body.expectedVersion, 5);
  await calls[2].answer({ id: "c", configurationVersion: 6 });
  assert.deepEqual(selectChart("1").ChartDatasetConfigs.map((cdc) => cdc.id), ["a", "b", "c"]);
  assert.equal(selectChart(1).configurationVersion, 6);

  // The refused save says why, takes the one that waited for it with it, and the next one starts anew
  const refused = updateChart.unwrap({ ...one, data: {} });
  const waited = removeCdc.unwrap({ ...one, cdc_id: "a" });
  await wait(5);
  calls[3].answer({ message: "Changed by someone else" }, { status: 409 });
  await assert.rejects(refused, { message: "Changed by someone else" });
  await assert.rejects(waited, { message: "Changed by someone else" });
  assert.equal(calls.length, 4);
  removeCdc.run({ ...one, cdc_id: "a" });
  await wait(5);
  await calls[4].answer({ configurationVersion: 7 });
  assert.deepEqual(slice.selectCdc(1, "a"), undefined);
  assert.deepEqual(slice.selectCdc(1, "b"), { id: "b" });
  await calls[1].answer({ id: 2, name: "Other", configurationVersion: 2 });
  assert.equal((await other).name, "Other");
});

test("an answer that is older than the chart only ends the loading", async () => {
  const { slice, calls } = await setup();
  slice.getChart.run(one);
  assert.equal(slice.selectChart(1).loading, true);
  slice.updateLocalChart({ id: 1, data: { name: "Newer", configurationVersion: 4 } });
  await wait(5);
  await calls[0].answer(chart(1, { configurationVersion: 3 }));
  assert.deepEqual([slice.selectChart(1).name, slice.selectChart(1).loading], ["Newer", false]);
});

test("only the run that started last changes a chart, also when it is refused", async () => {
  const { slice, calls } = await setup();
  slice.runQueryWithFilters.run({ ...one, filters: [{ value: "east" }] });
  slice.runQueryWithFilters.run({ ...one, filters: [{ value: "west" }] });
  const refused = slice.runQuery.unwrap(one);
  slice.runQueryWithFilters.run({ ...one, filters: [{ value: "north" }] });
  await wait(5);
  await calls[3].answer(chart(1, { rows: "north" }));
  calls[2].answer({ message: "No", recovery: { message: "Do this" } }, { status: 400 });
  await assert.rejects(refused, { message: "No", refusal: { message: "Do this" } });
  await calls[1].answer(chart(1, { rows: "west" }));
  await calls[0].answer(chart(1, { rows: "east" }));
  assert.equal(slice.selectChart(1).rows, "north");
  assert.equal(slice.selectChart(1).refreshError, undefined);
  assert.equal(slice.shouldSkipFiltering(slice.selectChart(1), [{ value: "north" }]), true);

  slice.runQuery.run(one);
  await wait(5);
  await calls[4].answer({ message: "No", recovery: { message: "Do this" } }, { status: 400 });
  assert.deepEqual(slice.selectChart(1).refreshError, { message: "Do this" });
  assert.deepEqual([slice.selectChart(1).rows, slice.selectChart(1).initialDataError], ["north", true]);
});

test("each change makes a new list, but a batch that no chart waits for", async () => {
  const { slice, calls } = await setup();
  const lists = [slice.selectCharts()];
  const isNew = () => {
    assert.equal(lists.includes(slice.selectCharts()), false);
    lists.push(slice.selectCharts());
  };
  slice.updateLocalChart({ id: 99, data: {} });
  isNew();
  slice.stageChart({ id: "new", staged: true });
  isNew();
  slice.clearStagedCharts();
  isNew();
  slice.getDashboardChartBatch.run({ project_id: 7, charts: [{ chart_id: 99 }] });
  assert.equal(slice.selectCharts(), lists.at(-1));
  await wait(5);
  await calls[0].answer([]);
  assert.equal(slice.selectCharts(), lists.at(-1));
  slice.removeChart.run(one);
  await wait(5);
  await calls[1].answer({});
  isNew();
  assert.deepEqual(slice.selectCharts().map((item) => item.id), [2]);
});

test("share links change the chart they belong to", async () => {
  const { slice, calls } = await setup();
  const policies = () => slice.selectChart(1).SharePolicies;
  const answer = async (thunk, input, data) => {
    thunk.run({ ...one, ...input });
    await wait(5);
    await calls.at(-1).answer(data);
  };
  await answer(slice.createSharePolicy, {}, { id: 5 });
  assert.deepEqual(policies(), [{ id: 5 }]);
  await answer(slice.updateSharePolicy, { policy_id: 5, data: { params: [] } }, { id: 5, params: [] });
  assert.deepEqual(policies(), [{ id: 5, params: [] }]);
  await answer(slice.deleteSharePolicy, { policy_id: 5 }, {});
  assert.deepEqual(policies(), []);
  slice.createSharePolicy.run(one);
  await wait(5);
  await calls.at(-1).answer({}, { status: 403 });
  assert.deepEqual([policies(), slice.selectChartsLoading()], [[], false]);
});

test("a visitor reads one chart without a session", async () => {
  const { slice, calls, auth } = await setup();
  auth.token = null;
  slice.getChart.run({ ...one, password: "secret" });
  slice.getSharedChart.run({ share_string: "link", token: "t", queryParams: { token: "other", theme: "dark" } });
  await wait(5);
  assert.equal(calls[0].line, "GET /chart/1?password=secret");
  assert.equal(calls[1].line, "GET /chart/share/link?token=t&theme=dark");
  assert.equal(calls[1].headers.has("authorization"), false);
});

test("the charts leave with their user, and so does what was still on its way", async () => {
  const { slice, calls, clearVisitor } = await setup();
  slice.getProjectCharts.run({ project_id: 7 });
  slice.createChart.run({ project_id: 7, data: {} });
  slice.getDashboardChartBatch.run({ project_id: 7, charts: [{ chart_id: 1 }] });
  await wait(5);
  clearVisitor();
  assert.deepEqual([slice.selectCharts(), slice.selectChartsLoading()], [[], false]);
  await calls[0].answer([chart(3)]);
  await calls[1].answer(chart(4));
  await calls[2].answer([{ id: 1, chart: chart(1) }]);
  assert.deepEqual([slice.selectCharts(), slice.selectChartsLoading()], [[], false]);
});

// C-15: a component that reads a frozen list does not go through it on each render
test("the charts are frozen all the way down, however they came in", async () => {
  const { slice } = await setup();
  const rows = () => ({ data: [{ x: 1 }] });
  const frozen = () => slice.selectCharts().every((item) => [item, item.chartData, item.chartData.data[0]]
    .every(Object.isFrozen)) && Object.isFrozen(slice.selectCharts());
  slice.setCharts([chart(1, { chartData: rows() }), chart(2, { chartData: rows() })]);
  assert.ok(frozen());
  slice.updateLocalChart({ id: 1, data: { chartData: rows() } });
  assert.ok(frozen());
  slice.stageChart(chart(3, { staged: true, chartData: rows() }));
  assert.ok(frozen());
  slice.clearStagedCharts();
  assert.ok(frozen());
});
