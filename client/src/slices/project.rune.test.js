import assert from "node:assert/strict";
import test from "node:test";
import cloneDeep from "lodash/cloneDeep.js";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

const refusal = (statusText) => new Response("{}", { status: 400, statusText });
const project = (id, more) => ({
  id, name: `Project ${id}`, Variables: [], ...more,
});

// The rune files over the real client. `server.answer` answers first; without it a write gives back its body.
async function setup() {
  const calls = [];
  const server = { projects: [project(1), project(2)], answer: null };
  globalThis.fetch = async (request) => {
    const { pathname, search } = new URL(request.url);
    const text = request.headers.get("content-type")?.startsWith("multipart") ? null : await request.text();
    const body = text ? JSON.parse(text) : undefined;
    calls.push({ line: `${request.method} ${pathname}${search}`, body, request });
    const answer = await server.answer?.({ method: request.method, pathname, body, signal: request.signal });
    if (answer) return answer;
    if (pathname.startsWith("/project/team/")) return json(server.projects);
    if (request.method === "GET") return json(project(Number(pathname.split("/")[2]), { full: true }));
    return json({ id: 9, ...body });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
    "../sources/shopify/shopify-report-access": { readShopifyReport: () => assert.fail("Unexpected Shopify request") },
  });
  const at = (path) => load(new URL(path, import.meta.url));
  const slice = {
    ...await at("./project.rune.js"), ...await at("./projectFilters.rune.js"), ...await at("./projectSharing.rune.js"),
  };
  const { onCharts } = await at("./publicDashboard.rune.js");
  const { clearVisitor } = await at("../api.rune.js");
  const state = () => ({
    loading: slice.selectProjectsLoading(),
    error: slice.selectProjectsError(),
    active: slice.selectProject(),
    data: slice.selectProjects(),
  });
  return { slice, calls, server, state, onCharts, clearVisitor };
}

const ids = (list) => list.map((item) => item.id);

test("the list and one project are read, and the active one follows them", async () => {
  const { slice, calls, state } = await setup();
  assert.equal((await slice.getProject.run({ project_id: 2, configurationOnly: true })).id, 2);
  assert.deepEqual([ids(state().data), state().active.id], [[2], 2]);
  assert.deepEqual(ids(await slice.getProjects.run({ team_id: 4 })), [1, 2]);

  // Another project becomes the active one only when asked to
  await slice.getProject.run({ project_id: 1 });
  assert.equal(state().active.id, 2);
  assert.equal(state().data[0].full, true);
  await slice.getProject.run({ project_id: 1, active: true });
  assert.equal(state().active.id, 1);
  await slice.getProject.run({ project_id: 7, active: true });
  assert.deepEqual([ids(state().data), state().active.id], [[1, 2], 1]);

  slice.changeActiveProject("2");
  assert.equal(state().active.id, 2);
  slice.changeActiveProject("99");
  assert.equal(state().active.id, 2);
  assert.deepEqual(calls.map((call) => call.line), [
    "GET /project/2?view=configuration", "GET /project/team/4", "GET /project/1", "GET /project/1", "GET /project/7",
  ]);
});

test("the writes send what the thunks sent and patch the list and the active project", async () => {
  const { slice, calls, state } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  slice.changeActiveProject(1);
  await slice.createProject.run({ data: { name: "New" } });
  await slice.updateProject.run({ project_id: 1, data: { id: 1, name: "One" } });
  await slice.updateProject.run({ project_id: 2, data: { id: 2, name: "Two" } });
  assert.deepEqual(state().data.map((item) => item.name), ["One", "Two", "New"]);
  assert.equal(state().active.name, "One");
  await slice.removeProject.run({ project_id: 2 });
  assert.deepEqual(ids(state().data), [1, 9]);

  const file = new File(["logo"], "logo.png");
  assert.equal((await slice.updateProjectLogo.unwrap({ project_id: 9, logo: [file] })).id, 9);
  assert.equal((await calls.at(-1).request.formData()).get("file").name, "logo.png");
  await slice.takeSnapshot.unwrap({ project_id: 1, options: { theme: "dark" } });
  await slice.generateDashboard.unwrap({ project_id: 1, template: "custom", data: { charts: [3] } });
  assert.deepEqual(calls.slice(1).map(({ line, body }) => [line, body]), [
    ["POST /project", { name: "New" }],
    ["PUT /project/1", { id: 1, name: "One" }],
    ["PUT /project/2", { id: 2, name: "Two" }],
    ["DELETE /project/2", undefined],
    ["POST /project/9/logo", undefined],
    ["POST /project/1/snapshot", { theme: "dark" }],
    ["POST /project/1/template/custom", { charts: [3] }],
  ]);
});

test("a failure sets the error until the list is asked for again, and leaves the data", async () => {
  const { slice, server, state } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  server.answer = () => refusal("Nope");
  await assert.rejects(slice.updateProject.unwrap({ project_id: 1, data: {} }), { message: "Nope" });
  assert.equal(await slice.updateProject.run({ project_id: 1, data: {} }), undefined);
  assert.deepEqual([state().loading, state().error, ids(state().data)], [false, true, [1, 2]]);

  server.answer = null;
  await slice.getProject.run({ project_id: 1 });
  assert.equal(state().error, true);
  const again = slice.getProjects.run({ team_id: 4 });
  assert.deepEqual([state().loading, state().error], [true, false]);
  await again;
  assert.deepEqual([state().loading, state().error], [false, false]);
});

test("a project read while the first load of the list runs is kept when that load fails", async () => {
  const { slice, server, state } = await setup();
  server.answer = async ({ pathname }) => {
    if (!pathname.startsWith("/project/team/")) return null;
    await wait(20);
    return refusal("Down");
  };
  const list = slice.getProjects.run({ team_id: 4 });
  await slice.getProject.run({ project_id: 2 });
  assert.equal(await list, undefined);
  assert.deepEqual([ids(state().data), state().active.id, state().error], [[2], 2, true]);
});

test("each of the reads that run at once gets its own answer, and an aborted one changes nothing", async () => {
  const { slice, server, state } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  server.answer = async ({ pathname }) => {
    await wait(pathname === "/project/1" ? 20 : 1);
    return null;
  };
  const answers = await Promise.all([1, 2].map((id) => slice.getProject.unwrap({ project_id: id })));
  assert.deepEqual(ids(answers), [1, 2]);
  // The one that answered first is active, as nothing was
  assert.equal(state().active.id, 2);

  const request = new AbortController();
  const aborted = slice.getProject.unwrap({ project_id: 1, active: true, signal: request.signal });
  request.abort();
  await assert.rejects(aborted, { name: "AbortError" });
  await wait(30);
  assert.deepEqual([state().active.id, state().loading, state().error], [2, false, true]);
});

test("what comes back after a sign-out is not kept", async () => {
  const { slice, server, state, clearVisitor } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  slice.changeActiveProject(1);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  server.answer = ({ pathname }) => gate.then(() => (pathname === "/project/8" ? refusal("Gone") : null));
  const late = [
    slice.getProjects.run({ team_id: 4 }), slice.getProject.run({ project_id: 1 }), slice.getProject.run({ project_id: 8 }),
    slice.createProject.run({ data: { name: "Late" } }), slice.saveDashboardLayout.run({ projectId: 1, data: {} }),
  ];
  await wait(5);
  clearVisitor();
  const empty = {
    loading: false, error: false, active: {}, data: [],
  };
  assert.deepEqual(state(), empty);
  release();
  await Promise.all(late);
  assert.deepEqual(state(), empty);
});

test("filters, variables and share links change once in the active project and once in the list", async () => {
  const { slice, server, calls, state } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  // The active project is now the same one as in the list
  slice.changeActiveProject(1);
  const both = (field) => {
    const { active, data } = state();
    assert.deepEqual(active[field], data[0][field]);
    assert.equal(data[1][field]?.length || 0, 0);
    return active[field];
  };
  const id = { project_id: 1 };

  await slice.createVariable.run({ ...id, data: { id: 5, name: "region" } });
  assert.deepEqual(both("Variables"), [{ id: 5, name: "region" }]);
  await slice.deleteVariable.run({ ...id, variable_id: 5 });
  assert.deepEqual(both("Variables"), []);

  await slice.updateDashboardFilter.run({ ...id, dashboard_filter_id: "a", data: {} });
  assert.equal(both("DashboardFilters"), undefined);
  await slice.createDashboardFilter.run({ ...id, configuration: { value: 1 }, onReport: false, dashboard_filter_id: "a" });
  await slice.createDashboardFilter.run({ ...id, configuration: { value: 2 }, onReport: true });
  assert.deepEqual(both("DashboardFilters"), [
    { id: "a", configuration: { value: 1 }, onReport: false }, { id: 9, configuration: { value: 2 }, onReport: true },
  ]);
  assert.deepEqual(calls.at(-1).body, { configuration: { value: 2 }, onReport: true });
  await slice.updateDashboardFilter.run({ ...id, dashboard_filter_id: "a", data: { id: "a", onReport: true } });
  assert.deepEqual(both("DashboardFilters")[0], { id: "a", onReport: true });
  server.answer = ({ body }) => json(body.filterIds.map((filter) => ({ id: filter })));
  await slice.reorderDashboardFilters.run({ ...id, filterIds: [9, "a"] });
  server.answer = null;
  await slice.deleteDashboardFilter.run({ ...id, dashboard_filter_id: 9 });
  assert.deepEqual(both("DashboardFilters"), [{ id: "a" }]);

  await slice.createSharePolicy.run(id);
  await slice.updateSharePolicy.run({ ...id, policy_id: 9, data: { params: [{ key: "k", value: "v" }] } });
  assert.deepEqual(both("SharePolicies"), [{ id: 9, params: [{ key: "k", value: "v" }] }]);
  await slice.generateShareToken.run({ ...id, data: { sharePolicyId: 9 } });
  await slice.deleteSharePolicy.run({ ...id, policy_id: 9 });
  assert.deepEqual(both("SharePolicies"), []);
  server.answer = () => json([{ id: 3 }]);
  await slice.getSharePolicies.run(id);
  assert.deepEqual(both("SharePolicies"), [{ id: 3 }]);
});

test("a saved layout shows its charts first, and a refusal says why and is not an error of the list", async () => {
  const { slice, server, state, onCharts } = await setup();
  await slice.getProjects.run({ team_id: 4 });
  slice.changeActiveProject(1);
  const shown = [];
  // The reducer of the charts freezes what it is given
  onCharts((charts) => shown.push([Object.freeze(charts), state().active.layoutOrder]));
  server.answer = () => json(project(1, { layoutOrder: [4], Charts: [{ id: 4, layout: { lg: [0, 0, 1, 1] } }] }));
  const saved = await slice.saveDashboardLayout.unwrap({ projectId: 1, data: { order: [4] } });
  assert.deepEqual([shown.length, ids(shown[0][0]), shown[0][1]], [1, [4], undefined]);
  assert.deepEqual([saved.layoutOrder, state().active.layoutOrder, state().data[0].layoutOrder], [[4], [4], [4]]);

  // What other code does with a project it got: a copy to change, and a change of the answer
  const copy = cloneDeep(state().active);
  copy.Charts[0].layout.lg.push(2);
  saved.layoutOrder.push(5);
  assert.deepEqual([state().active.Charts[0].layout.lg.length, state().active.layoutOrder], [4, [4]]);

  server.answer = () => Response.json({ message: "Changed by someone else" }, { status: 409 });
  await assert.rejects(slice.saveDashboardLayout.unwrap({ projectId: 1, data: {} }), { message: "Changed by someone else" });
  server.answer = () => Response.json({}, { status: 500 });
  await assert.rejects(
    slice.saveDashboardLayout.unwrap({ projectId: 1, data: {} }), { message: "The layout could not be saved. Try again." },
  );
  assert.deepEqual([state().loading, state().error], [false, false]);
});
