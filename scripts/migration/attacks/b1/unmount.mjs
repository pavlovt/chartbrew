// A reader that goes away while the read it asked for runs, on the rune files of the app and under Node.
//   cd client && node --experimental-vm-modules ../scripts/migration/attacks/b1/unmount.mjs
import { loader } from "../../../../client/test/rune-loader.mjs";
import { json, wait } from "../../../../client/test/network.mjs";

const client = new URL("../../../../client/", import.meta.url);

async function fresh() {
  const seen = [];
  globalThis.fetch = async (request) => {
    const entry = { url: new URL(request.url).pathname, aborted: false };
    seen.push(entry);
    request.signal.addEventListener("abort", () => { entry.aborted = true; });
    await wait(30);
    if (entry.aborted) throw new DOMException("aborted", "AbortError");
    return json([{ id: seen.length }]);
  };
  const load = loader({ "./config/settings": { API_HOST: "http://localhost" }, "./modules/auth": { getAuthToken: () => "t" } });
  const { follow } = await load(new URL("test/follow.rune.js", client));
  const team = await load(new URL("src/slices/team.rune.js", client));
  return { seen, follow, team };
}
const outcome = (promise) => Promise.race([
  promise.then((v) => `gives ${JSON.stringify(v)}`, (e) => `rejects ${e.name}: ${e.message}`), wait(500).then(() => "never ends"),
]);
const say = (name, ...rest) => process.stdout.write(`${name}: ${rest.join(" | ")}\n`);
const log = (seen) => JSON.stringify(seen.map((r) => `${r.url}${r.aborted ? " aborted" : ""}`));

for (const how of ["run", "unwrap"]) {
  const { seen, follow, team } = await fresh();
  const stop = follow(() => team.selectTeamMembers());
  const answer = outcome(team.getTeamMembers[how]({ team_id: 1 }));
  await wait(10);
  stop();
  say(`reader gone while ${how} runs`, await answer, log(seen), `state ${JSON.stringify(team.selectTeamMembers())}`);
  const again = follow(() => team.selectTeamMembers());
  await wait(60);
  say("  a reader comes back", log(seen), JSON.stringify(team.selectTeamMembers()));
  again();
}
{
  const { seen, follow, team } = await fresh();
  const stop = follow(() => team.selectTeamMembers());
  const first = outcome(team.getTeamMembers.run({ team_id: 1 }));
  await wait(10);
  stop();
  const again = follow(() => team.selectTeamMembers());
  say("one reader replaced by another", await first, log(seen), JSON.stringify(team.selectTeamMembers()));
  again();
}
{
  const { seen, follow, team } = await fresh();
  const stop = follow(() => team.selectTeamMembers());
  const first = outcome(team.getTeamMembers.unwrap({ team_id: 1 }));
  await wait(10);
  stop();
  await wait(5);
  const again = follow(() => team.selectTeamMembers());
  say("gone, then back before the answer", await first, log(seen), JSON.stringify(team.selectTeamMembers()));
  again();
}
{
  const { seen, follow, team } = await fresh();
  const stop = follow(() => team.selectTeamMembers());
  const first = outcome(team.getTeamMembers.unwrap({ team_id: 1 }));
  const second = outcome(team.getTeamMembers.unwrap({ team_id: 1 }));
  say("asked twice at once (StrictMode)", await first, await second, log(seen), JSON.stringify(team.selectTeamMembers()));
  const other = outcome(team.getTeamMembers.unwrap({ team_id: 1 }));
  await wait(5);
  const switched = outcome(team.getTeamMembers.unwrap({ team_id: 2 }));
  say("team changed while the read runs", await other, await switched, log(seen), JSON.stringify(team.selectTeamMembers()));
  stop();
}
