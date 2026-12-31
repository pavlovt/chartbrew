import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

const text = (body, status = 400) => new Response(body, { status, statusText: "Bad" });
const dataset = (id, more) => ({
  id, name: `Dataset ${id}`, draft: false, DataRequests: [{ id: 1 }, { id: 2 }], VariableBindings: [{ id: 1 }, { id: 2 }], ...more,
});

// The rune files over the real client. `server.answer` answers first; without it a write gives back its body.
async function setup() {
  const calls = [];
  const server = { datasets: [dataset(1), dataset(2, { draft: true })], answer: null };
  globalThis.fetch = async (request) => {
    const { pathname, search } = new URL(request.url);
    const sent = await request.text();
    const body = sent ? JSON.parse(sent) : undefined;
    calls.push([`${request.method} ${pathname}${search}`, body]);
    const answer = await server.answer?.({ method: request.method, pathname, body });
    if (answer) return answer;
    if (pathname.endsWith("/datasets") && request.method === "GET") return json(server.datasets);
    return json({ id: 9, ...body });
  };
  const settings = { API_HOST: "http://localhost" };
  const auth = { getAuthToken: () => "session" };
  const load = loader({
    "./config/settings": settings, "../config/settings": settings, "./modules/auth": auth, "../modules/auth": auth,
  });
  const at = (path) => load(new URL(path, import.meta.url));
  const slice = {
    ...await at("./dataset.rune.js"), ...await at("./datasetRequests.rune.js"),
    ...await at("./datasetVariables.rune.js"), ...await at("./datasetIntelligence.rune.js"),
  };
  const { saveActiveTeam } = await at("./team.rune.js");
  const { clearVisitor } = await at("../api.rune.js");
  saveActiveTeam({ id: 1 });
  return { slice, calls, server, saveActiveTeam, clearVisitor };
}

const ids = (list) => list.map((item) => item.id);
const one = { team_id: 1, dataset_id: 1 };
const request = { ...one, dataRequest_id: 1 };

test("the lists of another team are hidden, and leave when the datasets of a new team are asked for", async () => {
  const { slice, server, saveActiveTeam } = await setup();
  assert.deepEqual(slice.selectDatasets(), []);
  await slice.getDatasets.run({ team_id: 1 });
  server.answer = () => json({ data: [{ x: 1 }] });
  await slice.runRequest.run(one);
  server.answer = null;
  assert.deepEqual([ids(slice.selectDatasets()), ids(slice.selectDatasetsNoDrafts())], [[1, 2], [1]]);
  assert.deepEqual([slice.selectResponses().length, slice.selectDatasetResponse(1)], [1, [{ x: 1 }]]);
  // The same arrays again until they change, so that an effect with them does not run on each render
  assert.equal(slice.selectDatasetsNoDrafts(), slice.selectDatasetsNoDrafts());

  saveActiveTeam({ id: 2 });
  assert.deepEqual([slice.selectDatasets(), slice.selectDatasetsNoDrafts(), slice.selectResponses(), slice.selectDataRequests(1)], [[], [], [], []]);
  assert.equal(slice.selectDataRequests(1), slice.selectDataRequests(99));
  saveActiveTeam({ id: "1" });
  assert.deepEqual(ids(slice.selectDatasets()), [1, 2]);

  // The same team is asked for again: the lists stay. Another one: they leave at once.
  const again = slice.getDatasets.run({ team_id: 1 });
  assert.deepEqual([slice.selectDatasetsLoading(), slice.selectDatasets().length, slice.selectResponses().length], [true, 2, 1]);
  await again;
  const other = slice.getDatasets.run({ team_id: 2 });
  assert.deepEqual([slice.selectDataset(1), slice.selectDatasetResponse(1)], [undefined, undefined]);
  await other;
  assert.equal(slice.selectDatasetsLoading(), false);
});

test("a late answer or failure for the previous team changes nothing", async () => {
  const { slice, server, saveActiveTeam } = await setup();
  for (const late of [() => json(dataset(10)), () => text("no")]) {
    saveActiveTeam({ id: 1 });
    await slice.getDatasets.run({ team_id: 1 });
    const go = {};
    server.answer = ({ pathname }) => (pathname.startsWith("/team/1/")
      ? new Promise((resolve) => { go.first = () => resolve(late()); })
      : new Promise((resolve) => { go.second = () => resolve(json([])); }));
    const first = slice.getDataset.run({ team_id: 1, dataset_id: 10 });
    saveActiveTeam({ id: 2 });
    const second = slice.getDatasets.run({ team_id: 2 });
    await wait(5);
    go.first();
    await first;
    assert.deepEqual([slice.selectDatasetsLoading(), slice.selectDatasets()], [true, []]);
    go.second();
    await second;
    assert.deepEqual([slice.selectDatasetsLoading(), slice.selectDatasets()], [false, []]);
    server.answer = null;
  }
});

test("the writes send what the thunks sent and patch the list", async () => {
  const { slice, calls, server } = await setup();
  await slice.getDatasets.run({ team_id: 1 });
  await slice.saveNewDataset.run({ team_id: 1, data: { id: 3, DataRequests: [{ id: 1, response: ["kept"] }] } });
  await slice.updateDataset.run({ ...one, dataset_id: 3, data: { id: 3, name: "Three", DataRequests: [{ id: 1 }, { id: 5, response: ["new"] }] } });
  assert.deepEqual(slice.selectDataset("3"), {
    id: 3, name: "Three", DataRequests: [{ id: 1, response: ["kept"] }, { id: 5, response: ["new"] }],
  });
  await slice.duplicateDataset.run({ ...one, name: "Copy" });
  assert.deepEqual(ids(slice.selectDatasets()), [9, 1, 2, 3]);
  // The list of the dataset page sends the ids of a selection as text: those stay until the list is read again
  await slice.deleteDataset.run({ ...one, dataset_id: "2" });
  await slice.deleteDataset.run({ ...one, dataset_id: 3 });
  assert.deepEqual(ids(slice.selectDatasets()), [9, 1, 2]);
  await slice.getRelatedCharts.run(one);
  await slice.deleteDrafts.run({ team_id: 1 });
  await slice.getDatasetIntelligence.run(one);
  await slice.refreshDatasetIntelligence.run(one);
  await slice.updateDatasetIntelligence.run({ ...one, overrides: { grain: "day" } });
  await slice.getDataRequestBuilderMetadata.run({ ...request, property_id: "a/b" });
  assert.deepEqual(calls.slice(3), [
    ["POST /team/1/datasets/1/duplicate", { name: "Copy" }],
    ["DELETE /team/1/datasets/2", undefined],
    ["DELETE /team/1/datasets/3", undefined],
    ["GET /team/1/datasets/1/charts", undefined],
    ["DELETE /team/1/datasets/drafts", undefined],
    ["GET /team/1/datasets/1/intelligence", undefined],
    ["POST /team/1/datasets/1/intelligence/refresh", undefined],
    ["PUT /team/1/datasets/1/intelligence/overrides", { grain: "day" }],
    ["GET /team/1/datasets/1/dataRequests/1/builder-metadata?property_id=a%2Fb", undefined],
  ]);

  server.answer = () => text("no");
  assert.equal(await slice.deleteDataset.run(one), undefined);
  await assert.rejects(slice.updateDataset.unwrap({ ...one, data: {} }), { message: "Failed to fetch datasets" });
  await assert.rejects(slice.duplicateDataset.unwrap(one), { message: "Failed to duplicate dataset" });
  await assert.rejects(slice.deleteDrafts.unwrap(one), { message: "Failed to delete drafts" });
  await assert.rejects(slice.getDatasetIntelligence.unwrap(one), { message: "Could not load dataset meaning" });
  assert.deepEqual([ids(slice.selectDatasets()), slice.selectDatasetsLoading()], [[9, 1, 2], false]);
});

test("a data request is created, saved, run and deleted, and its last rows stay in the dataset", async () => {
  const { slice, calls, server } = await setup();
  await slice.getDatasets.run({ team_id: 1 });
  const requests = () => slice.selectDataRequests("1");
  await slice.createDataRequest.run({ ...one, data: { connection_id: 4 } });
  await slice.updateDataRequest.run({ ...request, data: { id: 1, query: "select 1" } });
  assert.deepEqual(requests(), [{ id: 1, query: "select 1" }, { id: 2 }, { id: 9, connection_id: 4 }]);

  server.answer = () => json({ dataRequest: { responseData: { data: [{ x: 1 }] }, dataRequest: { id: 1, query: "ran" } } });
  const running = slice.runDataRequest.run({ ...request, getCache: true });
  assert.deepEqual(requests()[0], { id: 1, query: "select 1", loading: true, error: false });
  assert.equal(slice.selectDatasetsLoading(), true);
  assert.deepEqual((await running).status, { statusCode: 200, statusText: "" });
  assert.deepEqual(requests()[0], { id: 1, query: "ran", loading: false, error: false, response: [{ x: 1 }] });
  assert.deepEqual(calls.at(-1), ["POST /team/1/datasets/1/dataRequests/1/request", { getCache: true }]);

  // What the data source refused is in the answer: a run never rejects
  server.answer = () => json({ status: { statusCode: 400 }, message: "no table" });
  await slice.runDataRequest.unwrap({ ...request, dataset_id: "1", dataRequest_id: "1" });
  assert.deepEqual([requests()[0].error, requests()[0].response.message, calls.at(-1)[1]], [true, "no table", {}]);
  server.answer = () => text("no table");
  assert.deepEqual(await slice.runDataRequest.unwrap(request), { response: "no table", status: { statusCode: 400, statusText: "Bad" } });
  assert.deepEqual([requests()[0].error, requests()[0].response], [false, undefined]);
  server.answer = () => Promise.reject(new TypeError("offline"));
  const offline = await slice.runDataRequest.unwrap(request);
  assert.deepEqual([offline.response.message, offline.status.statusCode], ["offline", 500]);
  assert.deepEqual(await slice.runRequest.unwrap(one), { status: { statusCode: 500, statusText: "Internal Server Error" } });

  server.answer = () => text("{}");
  await assert.rejects(slice.updateDataRequest.unwrap({ ...request, data: {} }), { message: "Could not save the request configuration." });
  await slice.deleteDataRequest.run({ ...one, dataRequest_id: 9 });
  assert.deepEqual(ids(requests()), [1, 2]);
  server.answer = () => json([{ id: 7 }]);
  await slice.getDataRequestsByDataset.run({ ...one, dataset_id: "1" });
  assert.deepEqual(ids(requests()), [1, 2]);
  await slice.getDataRequestsByDataset.run(one);
  assert.deepEqual(ids(requests()), [7]);
});

test("variables are added, changed and removed, of a dataset and of a data request", async () => {
  const { slice, calls, server } = await setup();
  await slice.getDatasets.run({ team_id: 1 });
  const bindings = () => slice.selectDataset(1).VariableBindings;
  await slice.createDatasetVariableBinding.run({ ...one, data: { name: "a" } });
  await slice.updateDatasetVariableBinding.run({ ...one, variable_id: 2, data: { id: 2, name: "b" } });
  assert.deepEqual(bindings(), [{ id: 1 }, { id: 2, name: "b" }, { id: 9, name: "a" }]);
  server.answer = () => json(dataset(1, { VariableBindings: [] }));
  await slice.deleteDatasetVariableBinding.run({ ...one, variable_id: 2 });
  assert.deepEqual(bindings(), []);

  // The answer is the data request
  for (const name of ["createVariableBinding", "updateVariableBinding", "deleteVariableBinding"]) {
    server.answer = () => json({ id: 1, last: name });
    await slice[name].run({ ...request, variable_id: 3, data: { v: 1 } });
    assert.deepEqual(slice.selectDataRequests(1), [{ id: 1, last: name }, { id: 2 }]);
  }
  assert.deepEqual(calls.slice(-3), [
    ["POST /team/1/datasets/1/dataRequests/1/variableBindings", { v: 1 }],
    ["PUT /team/1/datasets/1/dataRequests/1/variableBindings/3", { v: 1 }],
    ["DELETE /team/1/datasets/1/dataRequests/1/variableBindings/3", undefined],
  ]);
  server.answer = () => text("no");
  await assert.rejects(slice.createVariableBinding.unwrap(request), { message: "Failed to create variable binding" });
  await assert.rejects(slice.updateDatasetVariableBinding.unwrap(one), { message: "Failed to update variable binding" });
  await assert.rejects(slice.deleteVariableBinding.unwrap(request), { message: "Failed to delete variable binding" });
});

test("nothing of a user stays after sign-out, and a late answer does not bring it back", async () => {
  const { slice, server, saveActiveTeam, clearVisitor } = await setup();
  await slice.getDatasets.run({ team_id: 1 });
  let answer;
  server.answer = () => new Promise((resolve) => { answer = () => resolve(json([dataset(5)])); });
  const late = slice.getDatasets.run({ team_id: 1 });
  await wait(5);
  clearVisitor();
  assert.deepEqual([slice.selectDataset(1), slice.selectDatasetsLoading()], [undefined, false]);
  // The next user is in the same team
  saveActiveTeam({ id: 1 });
  server.answer = null;
  await slice.getDatasets.run({ team_id: 1 });
  answer();
  await late;
  assert.deepEqual(ids(slice.selectDatasets()), [1, 2]);
});

// C-14: in a deep `$state` a component gets a copy of each part of the lists, and 10,000 datasets took four times as long
// to show as with Redux.
test("the lists hold the objects of the answers themselves, not copies", async () => {
  const { slice, server } = await setup();
  const answer = await slice.getDatasets.run({ team_id: 1 });
  assert.equal(slice.selectDatasets(), answer);
  const [, second] = answer;
  const rows = [{ x: 1 }];
  server.answer = () => json({ data: rows });
  await slice.runRequest.run(one);
  await slice.updateDataset.run({ ...one, data: {} });
  assert.notEqual(slice.selectDatasets(), answer);
  assert.equal(slice.selectDataset(2), second);
  const { data } = await slice.runRequest.run(one);
  assert.equal(slice.selectDatasetResponse(1), data);
  // Frozen all the way down, or re-runes looks into every row on each render (C-15)
  const parts = [slice.selectDatasets(), slice.selectDataset(1).DataRequests[0], slice.selectResponses(), data[0]];
  assert.deepEqual(parts.map(Object.isFrozen), [true, true, true, true]);
});
