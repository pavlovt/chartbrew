import assert from "node:assert/strict";
import test from "node:test";
import { json, wait } from "../../test/network.mjs";
import { loader } from "../../test/rune-loader.mjs";

// The rune file over the real client, with a server that keeps teams. `server.answer` replaces one answer.
async function setup() {
  const calls = [];
  const server = {
    teams: [{ id: 1, name: "One" }, { id: 2, name: "Two" }],
    members: [
      { id: 5, TeamRoles: [{ id: 50, role: "projectViewer", projects: [3] }] },
      { id: 6, TeamRoles: [{ id: 60, role: "teamOwner", projects: [3] }] },
    ],
    answer: null,
  };
  globalThis.fetch = async (request) => {
    const url = new URL(request.url);
    const text = await request.text();
    calls.push({ method: request.method, path: url.pathname, body: text ? JSON.parse(text) : undefined });
    if (server.answer) return server.answer(request);
    if (url.pathname.endsWith("/members")) return json(server.members);
    if (url.pathname.endsWith("/role")) return json({ id: 50, role: "projectEditor", projects: [] });
    if (url.pathname.includes("/member/")) return json({ id: 6 });
    if (url.pathname.endsWith("/invite")) return json({ url: "http://invite" });
    if (url.pathname === "/team" && request.method === "GET") return json(server.teams);
    if (url.pathname === "/team") return json({ id: 9, name: "New" });
    const id = Number(url.pathname.split("/")[2]);
    if (request.method === "DELETE") return json({ id });
    return json({ id, name: "Changed" });
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "session" },
    "../config/settings": { API_HOST: "http://localhost" },
    "../modules/auth": { getAuthToken: () => "session" },
  });
  const slice = await load(new URL("./team.rune.js", import.meta.url));
  const { clearVisitor } = await load(new URL("../api.rune.js", import.meta.url));
  const { follow } = await load(new URL("../../test/follow.rune.js", import.meta.url));
  const stop = follow(() => [slice.selectTeams(), slice.selectTeamMembers(), slice.selectTeam()]);
  const names = () => slice.selectTeams().map((team) => team.name);
  return { slice, calls, server, names, clearVisitor, stop };
}

const paths = (calls) => calls.map(({ method, path }) => `${method} ${path}`);

test("the lists are read when asked, and the writes patch them and the active team", async (t) => {
  const { slice, calls, names, stop } = await setup();
  t.after(stop);
  await wait(10);
  assert.deepEqual(calls, []);
  await slice.getTeams.run();
  await slice.getTeamMembers.run({ team_id: 1 });
  assert.deepEqual(slice.selectProjectMembers("3").map((member) => member.id), [5]);

  await slice.createTeam.run({ name: "New" });
  assert.equal(slice.selectTeam().id, 9);
  await slice.updateTeam.run({ team_id: 1, data: { name: "Changed" } });
  assert.deepEqual(names(), ["Changed", "Two", "New"]);
  assert.equal(slice.selectTeam().id, 1);
  await slice.updateTeamRole.run({ team_id: 1, memberId: 5, data: { role: "projectEditor" } });
  await slice.deleteTeamMember.run({ team_id: 1, memberId: 6 });
  assert.deepEqual(slice.selectTeamMembers().map((member) => member.TeamRoles[0].role), ["projectEditor"]);
  await slice.deleteTeam.run(2);
  assert.deepEqual(names(), ["Changed", "New"]);
  assert.deepEqual(slice.selectTeam(), {});
  assert.equal(await slice.generateInviteUrl.run({ team_id: 1 }), "http://invite");
  await wait(20);
  assert.deepEqual(paths(calls), [
    "GET /team", "GET /team/1/members", "POST /team", "PUT /team/1", "PUT /team/1/role",
    "DELETE /team/1/member/6", "DELETE /team/2", "POST /team/1/invite",
  ]);
  assert.deepEqual(calls[4].body, { role: "projectEditor", user_id: 5 });
});

test("a refusal rejects with the text of the thunk and changes nothing", async (t) => {
  const { slice, server, names, stop } = await setup();
  t.after(stop);
  await slice.getTeams.run();
  server.answer = () => json({ message: "Not yours", error: "No key" }, { status: 403 });
  await assert.rejects(slice.updateTeam.unwrap({ team_id: 1, data: {} }), { message: "Not yours" });
  await assert.rejects(slice.createApiKey.unwrap({ team_id: 1, key: {} }), { message: "No key" });
  await assert.rejects(slice.createTeam.unwrap({}), { message: "Error creating team" });
  assert.equal(await slice.deleteTeam.run(1), undefined);
  await assert.rejects(slice.getTeams.unwrap());
  assert.deepEqual(names(), ["One", "Two"]);
});

test("a late answer for a team that was switched away from does not make it active", async (t) => {
  const { slice, stop } = await setup();
  t.after(stop);
  slice.saveActiveTeam({ id: 1 });
  const late = slice.getTeam.run(1);
  slice.saveActiveTeam({ id: 2 });
  await late;
  assert.equal(slice.selectTeam().id, 2);
});

test("sign-out leaves nothing of the team", async (t) => {
  const { slice, calls, names, clearVisitor, stop } = await setup();
  t.after(stop);
  await slice.getTeams.run();
  await slice.getTeamMembers.run({ team_id: 1 });
  slice.saveActiveTeam({ id: 1 });
  clearVisitor();
  await wait(10);
  assert.deepEqual([names(), slice.selectTeamMembers(), slice.selectTeam()], [[], [], {}]);
  assert.equal(calls.length, 2);
});

test("a missing business logo is none, and another refusal is an error", async (t) => {
  const { slice, server, stop } = await setup();
  t.after(stop);
  server.answer = () => new Response("", { status: 404 });
  assert.equal(await slice.getBusinessProfileLogo(1), null);
  server.answer = () => new Response("", { status: 500 });
  await assert.rejects(slice.getBusinessProfileLogo(1), /Unable to load business logo/);
});
