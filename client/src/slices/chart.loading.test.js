import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../test/rune-loader.mjs";

async function setup(fetch) {
  globalThis.fetch = fetch;
  const settings = { API_HOST: "http://localhost" };
  const auth = { getAuthToken: () => "token" };
  const load = loader({
    "./config/settings": settings,
    "../config/settings": settings,
    "./modules/auth": auth,
    "../modules/auth": auth,
    "../sources/shopify/shopify-report-access": { readShopifyReport: () => assert.fail("Unexpected Shopify request") },
  });
  const slice = {
    ...await load(new URL("./chart.rune.js", import.meta.url)),
    ...await load(new URL("./chartData.rune.js", import.meta.url)),
  };
  slice.setCharts([{ id: 1, initialDataPending: true }]);
  return slice;
}

test("chart loading fails independently and can be retried", async () => {
  let response = { ok: false, status: 500, json: async () => ({ message: "Offline" }) };
  const { getDashboardChartBatch, selectCharts, selectChartsLoading } = await setup(async () => response);
  const args = { project_id: 1, charts: [{ chart_id: 1, filters: [], variables: {} }] };
  const request = getDashboardChartBatch.run(args);
  assert.equal(selectChartsLoading(), false);
  assert.equal(selectCharts()[0].initialDataPending, true);
  await request;
  assert.equal(selectCharts()[0].initialDataPending, false);
  assert.equal(selectCharts()[0].initialDataError, true);
  response = { ok: true, status: 200, json: async () => [{ id: 1, chart: { id: 1, render: { rows: [1] } } }] };
  await getDashboardChartBatch.run(args);
  assert.equal(selectCharts()[0].initialDataError, false);
  assert.equal(selectCharts()[0].render.rows[0], 1);
});

test("navigation cancels fetch and old requests cannot replace new placeholders", async () => {
  let signal;
  const response = Promise.withResolvers();
  const { getDashboardChartBatch, selectCharts, setCharts } = await setup((url, options) => {
    signal = options.signal;
    return response.promise;
  });
  const navigation = new AbortController();
  const request = getDashboardChartBatch.run({
    project_id: 1, charts: [{ chart_id: 1, filters: [], variables: {} }], signal: navigation.signal,
  });
  setCharts([{ id: 1, initialDataPending: true }]);
  navigation.abort();
  await request;
  assert.equal(signal.aborted, true);
  assert.equal(selectCharts()[0].initialDataPending, true);
  assert.equal(selectCharts()[0].initialDataError, undefined);
  response.resolve({ ok: true, status: 200, json: async () => ({ id: 1, render: {} }) });
});


test("filtered batch results record their payload and ignore older responses", async () => {
  const pending = [];
  const { getDashboardChartBatch, selectCharts, shouldSkipFiltering } = await setup(() => {
    const deferred = Promise.withResolvers();
    pending.push(deferred);
    return deferred.promise;
  });
  const old = { chart_id: 1, filters: [], variables: { country: "US" } };
  const current = { chart_id: 1, filters: [], variables: { country: "GB" } };
  const first = getDashboardChartBatch.run({ project_id: 1, charts: [old] });
  const second = getDashboardChartBatch.run({ project_id: 1, charts: [current] });
  pending[1].resolve({ ok: true, status: 200, json: async () => [{ id: 1, chart: { id: 1, render: { country: "GB" } } }] });
  await second;
  pending[0].resolve({ ok: true, status: 200, json: async () => [{ id: 1, chart: { id: 1, render: { country: "US" } } }] });
  await first;
  const chart = selectCharts()[0];
  assert.equal(chart.render.country, "GB");
  assert.equal(shouldSkipFiltering(chart, current.filters, current.variables), true);
  assert.equal(shouldSkipFiltering(chart, old.filters, old.variables), false);
});


test("public batches send passwords in headers and preserve share credentials", async () => {
  const calls = [];
  const { getDashboardChartBatch } = await setup(async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, json: async () => [{ id: 1, chart: { id: 1, render: {} } }] };
  });
  const charts = [{ chart_id: 1, filters: [{ field: "country", operator: "is", value: "GB" }], variables: { currency: "GBP" } }];
  for (const report of [false, true]) {
    await getDashboardChartBatch.unwrap({ project_id: 7, charts, publicAccess: {
      brewName: "shared-dashboard", report, password: "secret", queryParams: { token: "share-token", tenant: "allowed", pass: "secret", password: "secret" },
    } });
    const { url, options } = calls.at(-1);
    assert.equal(options.headers.pass, "secret");
    assert.equal(url.includes("secret"), false);
    assert.equal(url.includes(report ? "/shared-dashboard/report/charts" : "/dashboard/shared-dashboard/charts"), true);
    assert.equal(new URL(url).searchParams.get("token"), "share-token");
    assert.deepEqual(JSON.parse(options.body).charts, charts);
  }
  await getDashboardChartBatch.unwrap({ project_id: 7, charts, publicAccess: {
    brewName: "shared-dashboard", report: true, queryParams: { accessToken: "snapshot-token" },
  } });
  assert.equal(calls.at(-1).url.includes("/dashboard/shared-dashboard/charts"), true);
});

test("a batch without a signal waits when the server asks for it, and then loads", async () => {
  const answers = [
    new Response("", { status: 429, headers: { "Retry-After": "0.05" } }),
    Response.json([{ id: 1, chart: { id: 1, render: { rows: [1] } } }]),
  ];
  const { getDashboardChartBatch, selectCharts } = await setup(async () => answers.shift());
  await getDashboardChartBatch.unwrap({ project_id: 1, charts: [{ chart_id: 1, filters: [], variables: {} }] });
  assert.deepEqual(selectCharts()[0].render.rows, [1]);
});
