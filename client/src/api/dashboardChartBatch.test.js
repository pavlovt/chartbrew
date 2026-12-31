import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../test/rune-loader.mjs";

const load = loader({
  "./config/settings": { API_HOST: "http://localhost:4019" },
  "./modules/auth": { getAuthToken: () => "token" },
});
const { requestDashboardChartBatch, retryAfterMilliseconds } = await load(new URL("./dashboardChartBatch.js", import.meta.url));

test("Retry-After accepts seconds and HTTP dates", () => {
  assert.equal(retryAfterMilliseconds("2"), 2000);
  assert.equal(retryAfterMilliseconds("Thu, 01 Jan 1970 00:00:05 GMT", 1000), 4000);
  assert.equal(retryAfterMilliseconds("invalid"), 1000);
});

test("429 retries keep the same filtered body and stop after three attempts", async (t) => {
  const bodies = [];
  t.mock.method(globalThis, "fetch", async (request) => {
    bodies.push(await request.text());
    return new Response(null, { status: 429, headers: { "Retry-After": "0" } });
  });
  const body = JSON.stringify({ charts: [{ chart_id: 1, filters: [{ field: "country", value: "GB" }], variables: {} }] });
  await assert.rejects(requestDashboardChartBatch("/batch", { method: "POST", body, signal: new AbortController().signal }), /Too many requests/);
  assert.deepEqual(bodies, [body, body, body]);
});

test("rate-limit waiting can be cancelled before a retry", async (t) => {
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls += 1;
    setImmediate(() => controller.abort());
    return new Response(null, { status: 429, headers: { "Retry-After": "0.01" } });
  });
  await assert.rejects(requestDashboardChartBatch("/batch", { signal: controller.signal }), { name: "AbortError" });
  assert.equal(calls, 1);
});

test("Retry-After pauses other batches and a successful retry returns data", async (t) => {
  const calls = [];
  const firstCall = Promise.withResolvers();
  t.mock.method(globalThis, "fetch", async (request) => {
    const { pathname } = new URL(request.url);
    calls.push(pathname);
    if (calls.length === 1) {
      firstCall.resolve();
      return new Response(null, { status: 429, headers: { "Retry-After": "0.1" } });
    }
    return Response.json([pathname]);
  });
  const options = { signal: new AbortController().signal };
  const first = requestDashboardChartBatch("/first", options);
  await firstCall.promise;
  await new Promise((resolve) => setImmediate(resolve));
  const second = requestDashboardChartBatch("/second", options);
  await new Promise((resolve) => setImmediate(resolve));
  const countDuringPause = calls.length;
  assert.deepEqual(await Promise.all([first, second]), [["/first"], ["/second"]]);
  assert.equal(countDuringPause, 1);
  assert.equal(calls.length, 3);
});
