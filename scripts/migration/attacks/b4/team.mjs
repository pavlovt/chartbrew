// B4: an operation for team 1 is on its way, the user switches to team 2 as `Sidebar.jsx` does, then the answer comes.
// Notes the `select…` that give a part of it. In `client`: node --experimental-vm-modules --no-warnings <this file>
import { readdirSync } from "node:fs";
import { loader } from "../../../../client/test/rune-loader.mjs";

const MARK = "OF-TEAM-ONE";
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const src = new URL("../../../../client/src/", import.meta.url);
const files = readdirSync(new URL("slices/", src)).filter((name) => name.endsWith(".rune.js") && name !== "ui.rune.js");
const answer = (name) => ({
  id: name === MARK ? 7 : 9, name, TeamRoles: [], Charts: [], dataset: { id: 7, name }, chart: { id: 7, name },
});
const input = (team) => ({
  team_id: team, project_id: team, chart_id: 7, connection_id: 7, dataset_id: 7, integration_id: 7, dataRequest_id: 7, template_id: 7,
  id: 7, method_id: 7, user_id: 7, data: {}, connection: {}, dataset: {}, variable: {}, files: {}, charts: [7], source: "a", slug: "b",
});
const LISTS = new Set(["getTeams", "getTeamMembers", "getTeamConnections", "getDatasets", "getTeamIntegrations", "getSavedQueries", "getTemplates", "getProjects"]);

async function app(isList) {
  globalThis.fetch = async (request) => {
    const isFirst = /\/(team|project)\/1(\/|$)/.test(new URL(request.url).pathname);
    await wait(isFirst ? 25 : 2);
    request.signal.throwIfAborted();
    const body = answer(isFirst ? MARK : "of two");
    return Response.json(isList || !isFirst ? [body] : body);
  };
  const settings = { API_HOST: "http://localhost" };
  const auth = { getAuthToken: () => "one", tokenKey: "session" };
  const load = loader({
    "./config/settings": settings, "../config/settings": settings, "./modules/auth": auth, "../modules/auth": auth,
    "react-cookies": { default: { save: () => {}, remove: () => {} } },
  });
  const all = {};
  for (const name of files) Object.assign(all, Object.fromEntries(Object.entries(await load(new URL(`slices/${name}`, src)))));
  return all;
}
const names = Object.entries(await app(false)).filter(([, value]) => value?.run).map(([name]) => name);
for (const name of names) {
  const left = new Set();
  for (const isList of [false, true]) {
    const slices = await app(isList);
    slices.saveActiveTeam({ id: 1, name: "one" });
    const run = slices[name].run(input(1));
    await wait(3);
    slices.saveActiveTeam({ id: 2, name: "two" });
    slices.clearConnections();
    slices.clearDatasets();
    for (const list of LISTS) slices[list]?.run(input(2));
    await Promise.race([run?.catch?.(() => {}), wait(200)]);
    await wait(8);
    Object.entries(slices).filter(([key]) => key.startsWith("select")).forEach(([key, select]) => {
      try {
        if (JSON.stringify(select(7) ?? null).includes(MARK)) left.add(key);
      } catch { /* needs another input */ }
    });
  }
  if (left.size) console.log(name, "->", [...left].join(" "));
}
console.log(names.length, "operations tried");
process.exit(0);
