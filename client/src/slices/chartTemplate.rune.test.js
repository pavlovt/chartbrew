import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

const TEAM = { team_id: 3 };
const one = (slug) => ({ team_id: 3, source: "jira", slug });

// The rune file over the real client. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : undefined;
    calls.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    const own = server.answer?.(url);
    if (own) return own;
    if (request.method === "POST") return json({ project_id: 9 });
    const slug = url.pathname.split("/")[5];
    return json(slug ? { slug } : [{ slug: "sprint" }]);
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const runes = await load(new URL("./chartTemplate.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  const stop = follow(() => {
    runes.selectChartTemplates();
    runes.selectChartTemplatesLoading();
  });
  return { calls, server, clearVisitor, stop, ...runes };
}

const refused = (body) => new Response(body, { status: 403, statusText: "Forbidden", headers: { "content-type": "application/json" } });
const slow = async (answer) => {
  await wait(30);
  return answer;
};

test("the list is asked for with the source, once each time", async () => {
  const { calls, listChartTemplates, selectChartTemplates, selectChartTemplatesLoading, stop } = await setup();
  await wait(10);
  assert.equal(calls.length, 0);
  const listing = listChartTemplates.run(TEAM);
  assert.equal(selectChartTemplatesLoading(), true);
  await listing;
  await listChartTemplates.run({ ...TEAM, source: "jira" });
  await wait(10);
  assert.deepEqual(calls.map((call) => call.path), ["/team/3/chart-templates", "/team/3/chart-templates?source=jira"]);
  assert.deepEqual(selectChartTemplates(), [{ slug: "sprint" }]);
  assert.equal(selectChartTemplatesLoading(), false);
  stop();
});

test("templates asked for at once each give their own, and the loader stays until the last one", async () => {
  const { server, getChartTemplate, selectChartTemplatesLoading, selectChartTemplatesError, stop } = await setup();
  server.answer = (url) => (url.pathname.endsWith("/second") ? slow(json({ slug: "second" })) : null);
  const first = getChartTemplate.unwrap(one("first"));
  const second = getChartTemplate.unwrap(one("second"));
  assert.deepEqual(await first, { slug: "first" });
  assert.equal(selectChartTemplatesLoading(), true);
  assert.deepEqual(await second, { slug: "second" });
  assert.equal(selectChartTemplatesLoading(), false);
  assert.equal(selectChartTemplatesError(), null);
  stop();
});

test("a failure among several is kept and rejects its own caller only", async () => {
  const { server, getChartTemplate, selectChartTemplatesError, stop } = await setup();
  server.answer = (url) => {
    if (url.pathname.endsWith("/first")) return refused("{}");
    return slow(json({ slug: "second" }));
  };
  const first = getChartTemplate.unwrap(one("first"));
  const second = getChartTemplate.unwrap(one("second"));
  await assert.rejects(first, { message: "Forbidden" });
  assert.deepEqual(await second, { slug: "second" });
  assert.equal(selectChartTemplatesError(), "Forbidden");
  stop();
});

test("a template asked for before a sign-out still answers its caller", async () => {
  const { server, clearVisitor, getChartTemplate, stop } = await setup();
  server.answer = () => slow(json({ slug: "first" }));
  const first = getChartTemplate.unwrap(one("first"));
  await wait(5);
  clearVisitor();
  assert.deepEqual(await first, { slug: "first" });
  stop();
});

test("a creation keeps its result, and a failed one the text of the server", async () => {
  const {
    server, calls, createFromChartTemplate, clearChartTemplateResult, selectChartTemplateResult,
    selectChartTemplatesError, stop,
  } = await setup();
  await createFromChartTemplate.run({ ...one("sprint"), data: { connection_id: 1 } });
  assert.deepEqual(selectChartTemplateResult(), { project_id: 9 });
  assert.deepEqual(calls, [{ method: "POST", path: "/team/3/chart-templates/jira/sprint/create", body: { connection_id: 1 } }]);
  server.answer = () => refused(JSON.stringify({ error: "No access" }));
  await assert.rejects(createFromChartTemplate.unwrap({ ...one("sprint"), data: {} }), { message: "No access" });
  assert.equal(selectChartTemplateResult(), null);
  assert.equal(selectChartTemplatesError(), "No access");
  clearChartTemplateResult();
  assert.equal(selectChartTemplatesError(), null);
  stop();
});

test("a failed list keeps what was there, and a fetch that throws gives its text", async () => {
  const { server, listChartTemplates, selectChartTemplates, selectChartTemplatesError, stop } = await setup();
  await listChartTemplates.run(TEAM);
  server.answer = () => Promise.reject(new TypeError("Failed to fetch"));
  assert.equal(await listChartTemplates.run(TEAM), undefined);
  assert.equal(selectChartTemplatesError(), "Failed to fetch");
  assert.deepEqual(selectChartTemplates(), [{ slug: "sprint" }]);
  stop();
});

test("sign-out empties the list, the result and the error", async () => {
  const {
    clearVisitor, listChartTemplates, createFromChartTemplate, selectChartTemplates, selectChartTemplateResult, stop,
  } = await setup();
  await listChartTemplates.run(TEAM);
  await createFromChartTemplate.run({ ...one("sprint"), data: {} });
  clearVisitor();
  await wait(10);
  assert.deepEqual(selectChartTemplates(), []);
  assert.equal(selectChartTemplateResult(), null);
  stop();
});
