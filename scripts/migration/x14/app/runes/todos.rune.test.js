import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "../../rune-loader.mjs";

const until = async (check) => {
  for (let tries = 0; tries < 400 && !check(); tries++) await new Promise((done) => setTimeout(done, 5));
  assert.ok(check(), "timed out");
};

async function setup(answer) {
  const calls = [];
  let list = [{ id: 1, title: "Milk", done: true }, { id: 2, title: "Bread", done: false }];
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const body = request.method === "POST" ? await request.json() : undefined;
    calls.push({ method: request.method, url: url.href, token: request.headers.get("authorization"), body });
    if (answer) return answer();
    if (request.method !== "POST") return Response.json(list.filter((todo) => url.searchParams.get("done") !== "true" || todo.done));
    list = [...list, { id: 9, ...body }];
    return Response.json(list.at(-1));
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "test-token" },
  });
  const runes = await load(new URL("./todos.rune.js", import.meta.url));
  const { filter } = await load(new URL("./filter.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../follow.rune.js", import.meta.url));
  return { calls, filter, follow, ...runes };
}

test("a resource that is read asks the fake host with the fake token", async () => {
  const { calls, follow, todos, view } = await setup();
  assert.deepEqual(todos.current, []);
  assert.equal(calls.length, 0);
  const stop = follow(() => view.count);
  await until(() => !todos.loading);
  assert.deepEqual(calls, [{ method: "GET", url: "http://localhost/todos?done=false", token: "Bearer test-token", body: undefined }]);
  assert.equal(view.count, 2);
  assert.equal(view.titles, "Milk, Bread");
  stop();
});

test("an action writes, sets $state, and the resource asks again", async () => {
  const { add, calls, follow, todos, ui, view } = await setup();
  const stop = follow(() => view.count);
  await until(() => view.count === 2);
  assert.equal(ui.selected, null);
  const made = await add.run("Eggs");
  assert.deepEqual(made, { id: 9, title: "Eggs" });
  assert.deepEqual(calls[1].body, { title: "Eggs" });
  assert.equal(ui.selected, 9);
  assert.equal(add.pending, false);
  await until(() => view.count === 3);
  assert.equal(view.titles, "Milk, Bread, Eggs");
  assert.deepEqual(calls.map((call) => call.method), ["GET", "POST", "GET"]);
  assert.equal(todos.error, undefined);
  stop();
});

test("$state of another rune file changes the call", async () => {
  const { calls, filter, follow, view } = await setup();
  const stop = follow(() => view.count);
  await until(() => view.count === 2);
  filter.done = true;
  await until(() => view.titles === "Milk");
  assert.equal(calls.at(-1).url, "http://localhost/todos?done=true");
  stop();
});

test("a failed answer is the error of the resource, with its status", async () => {
  const { follow, todos, view } = await setup(() => new Response("Not allowed", { status: 403 }));
  const stop = follow(() => view.count);
  await until(() => todos.error !== undefined);
  assert.equal(todos.error.status, 403);
  assert.deepEqual(todos.current, []);
  stop();
});
