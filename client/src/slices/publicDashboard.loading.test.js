import assert from "node:assert/strict";
import test from "node:test";
import { json } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

async function setup(fetch) {
  globalThis.fetch = fetch;
  const settings = { API_HOST: "https://charts.example" };
  const auth = { getAuthToken: () => null };
  const shopify = Promise.withResolvers();
  const load = loader({
    "./config/settings": settings,
    "../config/settings": settings,
    "./modules/auth": auth,
    "../modules/auth": auth,
    "../sources/shopify/shopify-report-access": { readShopifyReport: () => shopify.promise },
  });
  const slice = await load(new URL("./publicDashboard.rune.js", import.meta.url));
  const { selectCharts } = await load(new URL("./chart.rune.js", import.meta.url));
  return { slice, selectCharts, shopify };
}

const failure = (promise) => promise.then(() => assert.fail("It gave an answer"), (error) => error);

for (const name of ["getPublicDashboard", "getReport"]) {
  test(`${name} loads configuration with password headers and chart placeholders`, async () => {
    const calls = [];
    const { slice, selectCharts } = await setup(async (request) => {
      calls.push({ request });
      return json({ id: 7, Charts: [{ id: 1, type: "line" }, { id: 2, type: "markdown" }] });
    });
    const project = await slice[name].unwrap({
      brewName: "shared", password: "secret", token: "token", configurationOnly: true,
      queryParams: { pass: "secret", password: "secret", token: "other", region: "east" },
      signal: new AbortController().signal,
    });
    const { request } = calls[0];
    const url = new URL(request.url);
    assert.equal(url.pathname, name === "getReport" ? "/project/shared/report" : "/project/dashboard/shared");
    assert.equal(url.search, "?token=token&region=east&view=configuration");
    assert.equal(request.url.includes("secret"), false);
    assert.equal(request.headers.get("pass"), "secret");
    assert.equal(request.headers.get("cache-control"), "no-cache");
    assert.equal(request.cache, "no-store");
    assert.deepEqual(selectCharts().map((chart) => chart.initialDataPending), [true, false]);
    assert.equal(project.id, 7);

    await slice[name].unwrap({ brewName: "shared", queryParams: { accessToken: "a" } });
    assert.equal(new URL(calls[1].request.url).pathname, "/project/dashboard/shared");
    assert.equal(calls[1].request.headers.has("pass"), false);
    assert.deepEqual(selectCharts().map((chart) => chart.initialDataPending), [false, false]);
  });

  test(`${name} cannot replace charts after its request is cancelled`, async () => {
    const deferred = Promise.withResolvers();
    const { slice, selectCharts } = await setup(() => deferred.promise);
    const request = new AbortController();
    const task = failure(slice[name].unwrap({ brewName: "shared", configurationOnly: true, signal: request.signal }));
    request.abort();
    deferred.resolve(json({ id: 7, Charts: [{ id: 1 }] }));
    assert.equal((await task).name, "AbortError");
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(selectCharts(), []);
  });

  test(`${name} says with which status it was refused, and the answers of two requests do not mix`, async () => {
    const waiting = [];
    const { slice, selectCharts } = await setup(() => {
      const deferred = Promise.withResolvers();
      waiting.push(deferred);
      return deferred.promise;
    });
    const first = failure(slice[name].unwrap({ brewName: "one" }));
    const second = slice[name].unwrap({ brewName: "two" });
    await new Promise((resolve) => setImmediate(resolve));
    waiting[1].resolve(json({ id: 2, Charts: [{ id: 5 }] }));
    waiting[0].resolve(new Response("{}", { status: 403 }));
    assert.equal((await first).message, "403");
    assert.equal((await second).id, 2);
    assert.deepEqual(selectCharts().map((chart) => chart.id), [5]);
  });
}

test("a Shopify report shows its charts unless it was cancelled", async () => {
  const { slice, selectCharts, shopify } = await setup(() => assert.fail("Unexpected request"));
  const request = new AbortController();
  const cancelled = failure(slice.getShopifyReport.unwrap({ signal: request.signal }));
  const kept = slice.getShopifyReport.unwrap({ signal: new AbortController().signal });
  request.abort();
  shopify.resolve({ id: 3, Charts: [{ id: 1, type: "bar" }, { id: 2, type: "markdown" }] });
  assert.equal((await cancelled).name, "AbortError");
  assert.equal((await kept).id, 3);
  assert.deepEqual(selectCharts().map((chart) => chart.initialDataPending), [true, false]);
});
