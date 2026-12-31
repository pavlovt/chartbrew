import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client, with a server that keeps integrations. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { rows: [{ id: "a", name: "Hook" }, { id: "b", name: "Slack" }], answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = ["POST", "PUT"].includes(request.method) ? await request.json() : undefined;
    calls.push({ method: request.method, path: `${url.pathname}${url.search}`, body });
    if (server.answer) return server.answer();
    if (url.pathname.startsWith("/apps/slack/")) return json([{ id: "general" }]);
    const id = url.pathname.split("/")[4];
    if (request.method === "POST") {
      server.rows.push({ id: "c", name: body.name });
      return json(server.rows.at(-1));
    }
    if (request.method === "PUT") return json(Object.assign(server.rows.find((row) => row.id === id), body));
    if (request.method === "DELETE") {
      server.rows = server.rows.filter((row) => row.id !== id);
      return json({ removed: true });
    }
    return json(id ? server.rows.find((row) => row.id === id) : server.rows);
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const runes = await load(new URL("./integration.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  // A component that shows the list
  const stop = follow(() => runes.selectIntegrations());
  return { calls, server, clearVisitor, stop, ...runes };
}

const names = (list) => list.map((item) => item.name);
const refused = () => new Response("Not allowed", { status: 403 });

test("nothing is asked until the list is asked for, and then once each time", async () => {
  const { calls, getTeamIntegrations, selectIntegrations, stop } = await setup();
  await wait(10);
  assert.deepEqual(selectIntegrations(), []);
  assert.equal(calls.length, 0);
  await getTeamIntegrations.run({ team_id: 3 });
  await getTeamIntegrations.run({ team_id: 3 });
  await wait(10);
  assert.deepEqual(calls, Array(2).fill({ method: "GET", path: "/team/3/integration", body: undefined }));
  assert.deepEqual(names(selectIntegrations()), ["Hook", "Slack"]);
  stop();
});

test("one integration is shown also when the list was never asked for, and is asked for each time", async () => {
  const { calls, clearVisitor, getIntegration, selectIntegrations, stop } = await setup();
  await getIntegration.run({ team_id: 3, integration_id: "a" });
  await getIntegration.run({ team_id: 3, integration_id: "a" });
  await wait(10);
  assert.deepEqual(names(selectIntegrations()), ["Hook"]);
  assert.deepEqual(calls.map((call) => call.path), Array(2).fill("/team/3/integration/a"));
  clearVisitor();
  await wait(10);
  assert.deepEqual(selectIntegrations(), []);
  stop();
});

test("an integration is added, replaced and removed, with no other request", async () => {
  const {
    calls, getTeamIntegrations, createIntegration, updateIntegration, deleteIntegration, selectIntegrations, stop,
  } = await setup();
  await getTeamIntegrations.run({ team_id: 3 });
  calls.length = 0;
  await createIntegration.run({ data: { team_id: 3, name: "New" } });
  assert.deepEqual(names(selectIntegrations()), ["Hook", "Slack", "New"]);
  await updateIntegration.run({ team_id: 3, integration_id: "a", data: { name: "Renamed" } });
  assert.deepEqual(names(selectIntegrations()), ["Renamed", "Slack", "New"]);
  assert.deepEqual(await deleteIntegration.run({ team_id: 3, integration_id: "b" }), { id: "b", data: { removed: true } });
  await wait(10);
  assert.deepEqual(names(selectIntegrations()), ["Renamed", "New"]);
  assert.deepEqual(calls.map((call) => `${call.method} ${call.path}`), [
    "POST /team/3/integration",
    "PUT /team/3/integration/a",
    "DELETE /team/3/integration/b",
  ]);
  stop();
});

test("the channels of Slack are asked for with the team, and the list is left", async () => {
  const { calls, getIntegrationChannels, selectIntegrations, stop } = await setup();
  assert.deepEqual(await getIntegrationChannels.unwrap({ team_id: 3, integration_id: "b" }), [{ id: "general" }]);
  assert.deepEqual(calls.map((call) => call.path), ["/apps/slack/b/channels?team_id=3"]);
  assert.deepEqual(selectIntegrations(), []);
  stop();
});

test("a failed read or write keeps the list, and unwrap rejects", async () => {
  const {
    server, getTeamIntegrations, getIntegration, createIntegration, updateIntegration, deleteIntegration,
    getIntegrationChannels, selectIntegrations, stop,
  } = await setup();
  await getTeamIntegrations.run({ team_id: 3 });
  server.answer = refused;
  assert.equal(await getTeamIntegrations.run({ team_id: 3 }), undefined);
  assert.equal(await getIntegration.run({ team_id: 3, integration_id: "a" }), undefined);
  await assert.rejects(createIntegration.unwrap({ data: { team_id: 3, name: "New" } }));
  await assert.rejects(updateIntegration.unwrap({ team_id: 3, integration_id: "a", data: { name: "Renamed" } }));
  await assert.rejects(deleteIntegration.unwrap({ team_id: 3, integration_id: "a" }));
  await assert.rejects(getIntegrationChannels.unwrap({ team_id: 3, integration_id: "b" }));
  assert.deepEqual(names(selectIntegrations()), ["Hook", "Slack"]);
  stop();
});

test("one integration read while the list is loading does not lose the list", async () => {
  const { getIntegration, getTeamIntegrations, selectIntegrations, stop } = await setup();
  const list = getTeamIntegrations.run({ team_id: 3 });
  await getIntegration.run({ team_id: 3, integration_id: "a" });
  await list;
  await wait(20);
  assert.deepEqual(names(selectIntegrations()), ["Hook", "Slack"]);
  stop();
});
