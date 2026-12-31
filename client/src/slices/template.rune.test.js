import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client, with a server that keeps templates. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = { rows: [{ id: 1, name: "Sales" }], answer: null };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : undefined;
    calls.push({ method: request.method, path: url.pathname, body });
    if (server.answer) return server.answer();
    if (request.method === "POST") {
      server.rows.push({ id: 2, name: body.name });
      return json(server.rows.at(-1));
    }
    if (request.method === "DELETE") {
      server.rows = server.rows.filter((row) => row.id !== Number(url.pathname.split("/")[4]));
      return json({ removed: true });
    }
    return json(server.rows);
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
  });
  const runes = await load(new URL("./template.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  // A component that shows the list and the loader
  const seen = [];
  const stop = follow(() => {
    runes.selectTemplates();
    seen.push(runes.selectTemplatesLoading());
  });
  return { calls, server, clearVisitor, seen, stop, ...runes };
}

const names = (list) => list.map((item) => item.name);
const refused = () => new Response("Not allowed", { status: 403 });

test("nothing is asked until the list is asked for, and each read is one request with a loader", async () => {
  const { calls, seen, getTemplates, selectTemplates, selectTemplatesLoading, stop } = await setup();
  await wait(10);
  assert.equal(calls.length, 0);
  assert.equal(selectTemplatesLoading(), false);
  for (let read = 1; read <= 2; read += 1) {
    seen.length = 0;
    const loading = getTemplates.run(3);
    assert.equal(selectTemplatesLoading(), true);
    await loading;
    await wait(10);
    assert.equal(calls.length, read);
    assert.ok(seen.includes(true));
    assert.equal(selectTemplatesLoading(), false);
  }
  assert.deepEqual(calls[0], { method: "GET", path: "/team/3/template", body: undefined });
  assert.deepEqual(names(selectTemplates()), ["Sales"]);
  stop();
});

test("a created template is added and a deleted one removed, with a loader and no other request", async () => {
  const { calls, getTemplates, createTemplate, deleteTemplate, selectTemplates, selectTemplatesLoading, stop } = await setup();
  await getTemplates.run(3);
  calls.length = 0;
  const creating = createTemplate.run({ team_id: 3, project_id: 5, name: "Costs" });
  assert.equal(selectTemplatesLoading(), true);
  await creating;
  assert.deepEqual(names(selectTemplates()), ["Sales", "Costs"]);
  const deleting = deleteTemplate.run({ team_id: 3, template_id: 1 });
  assert.equal(selectTemplatesLoading(), true);
  await deleting;
  await wait(10);
  assert.equal(selectTemplatesLoading(), false);
  assert.deepEqual(names(selectTemplates()), ["Costs"]);
  assert.deepEqual(calls, [
    { method: "POST", path: "/team/3/template", body: { project_id: 5, name: "Costs" } },
    { method: "DELETE", path: "/team/3/template/1", body: undefined },
  ]);
  stop();
});

test("a failed read or write keeps the list and ends the loader", async () => {
  const { server, getTemplates, createTemplate, deleteTemplate, selectTemplates, selectTemplatesLoading, stop } = await setup();
  await getTemplates.run(3);
  server.answer = refused;
  assert.equal(await getTemplates.run(3), undefined);
  assert.equal(await createTemplate.run({ team_id: 3, project_id: 5, name: "Costs" }), undefined);
  assert.equal(await deleteTemplate.run({ team_id: 3, template_id: 1 }), undefined);
  await assert.rejects(deleteTemplate.unwrap({ team_id: 3, template_id: 1 }));
  assert.deepEqual(names(selectTemplates()), ["Sales"]);
  assert.equal(selectTemplatesLoading(), false);
  stop();
});

test("sign-out empties the list", async () => {
  const { calls, clearVisitor, getTemplates, selectTemplates, stop } = await setup();
  await getTemplates.run(3);
  clearVisitor();
  await wait(10);
  assert.deepEqual(selectTemplates(), []);
  assert.equal(calls.length, 1);
  stop();
});

test("a template made while the list is loaded again does not drop the load", async (t) => {
  const { createTemplate, getTemplates, selectTemplates, server, stop } = await setup();
  t.after(stop);
  await getTemplates.run(3);
  server.rows.push({ id: 7, name: "Of a colleague" });
  const list = getTemplates.run(3);
  await createTemplate.run({ team_id: 3, project_id: 5, name: "Costs" });
  await list;
  await wait(20);
  assert.ok(names(selectTemplates()).includes("Of a colleague"));
});
