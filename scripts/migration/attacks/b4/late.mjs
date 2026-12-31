// B4: every operation of every rune file is started by the first user, who then leaves (`clearVisitor`) before the
// answer. Afterwards no `select…` may give a part of that answer. In `client`:
//   node --experimental-vm-modules --no-warnings ../scripts/migration/attacks/b4/late.mjs [part of a name]
import { readdirSync } from "node:fs";
import { loader } from "../../../../client/test/rune-loader.mjs";

const MARK = "OF-THE-FIRST-USER";
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
const [only = ""] = process.argv.slice(2);
const src = new URL("../../../../client/src/", import.meta.url);
const one = () => ({
  id: 7, name: MARK, token: MARK, error: null, TeamRoles: [], Charts: [{ id: 5, name: MARK, ChartDatasetConfigs: [] }],
  chart: { id: 5, name: MARK }, dataset: { id: 7, name: MARK }, PinnedDashboards: [{ id: 7, name: MARK }], tutorials: { a: MARK },
});
const shapes = { object: one, list: () => [one()] };
const input = {
  id: 7, team_id: 1, teamId: 1, project_id: 1, chart_id: 5, connection_id: 7, dataset_id: 7, integration_id: 7, user_id: 7,
  dataRequest_id: 7, template_id: 7, alert_id: 7, method_id: 7, pin_id: 7, data: one(), connection: one(), files: {},
  tutorial: { a: true }, dataset: one(), signal: new AbortController().signal, charts: [5], variable: one(),
};
const files = readdirSync(new URL("slices/", src)).filter((name) => name.endsWith(".rune.js") && name !== "ui.rune.js");

const cookies = [];
async function app(shape) {
  const calls = { count: 0 };
  // As the browser: a request that is aborted rejects.
  globalThis.fetch = async (request) => {
    calls.count += 1;
    await wait(15);
    request.signal.throwIfAborted();
    return Response.json(shape());
  };
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "../config/settings": { API_HOST: "http://localhost" },
    "../modules/auth": { getAuthToken: () => "one", tokenKey: "session" },
    "./modules/auth": { getAuthToken: () => "one" },
    "react-cookies": { default: { save: (key, value) => cookies.push(value), remove: () => { cookies.length = 0; } } },
  });
  const { clearVisitor } = await load(new URL("api.rune.js", src));
  const slices = {};
  for (const name of files) slices[name] = await load(new URL(`slices/${name}`, src));
  return { clearVisitor, slices, calls };
}
const shown = (slices) => Object.entries(slices).flatMap(([file, slice]) => Object.entries(slice)
  .filter(([name, value]) => name.startsWith("select") && typeof value === "function")
  .filter(([, select]) => {
    try {
      return JSON.stringify(select(7) ?? null).includes(MARK);
    } catch {
      return false;
    }
  }).map(([name]) => `${file}:${name}`));

let tried = 0;
let unasked = 0;
const bad = {};
for (const [shapeName, shape] of Object.entries(shapes)) {
  const { slices } = await app(shape);
  for (const [file, slice] of Object.entries(slices)) {
    for (const [name, operation] of Object.entries(slice)) {
      if (!operation?.run || !name.includes(only)) continue;
      const fresh = await app(shape);
      cookies.length = 0;
      const run = fresh.slices[file][name].run(input);
      await wait(2);
      fresh.clearVisitor();
      await Promise.race([run?.catch?.(() => {}), wait(200)]);
      await wait(5);
      tried += 1;
      if (!fresh.calls.count) { unasked += 1; if (shapeName === "object") console.log("  no request:", name); }
      const left = shown(fresh.slices);
      if (left.length) (bad[`${file} ${name}`] ??= new Set()).add(left.join(" "));
      if (cookies.length) (bad[`${file} ${name}`] ??= new Set()).add("COOKIE");
    }
  }
}
Object.entries(bad).forEach(([name, left]) => console.log(name, "->", [...left].join(" | ").slice(0, 110)));
console.log(`${tried} runs, ${unasked} without a request, ${Object.keys(bad).length} operations leave something of the first user`);
process.exit(Object.keys(bad).length ? 1 : 0);
