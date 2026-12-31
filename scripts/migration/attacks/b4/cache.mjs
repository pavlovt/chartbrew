// B4: does torioki keep an answer that a second user could get? In `client`: node --experimental-vm-modules --no-warnings <this file>
import { loader } from "../../../../client/test/rune-loader.mjs";

const src = new URL("../../../../client/src/", import.meta.url);
const session = { token: "first" };
let requests = 0;
globalThis.fetch = async (request) => { requests += 1; return Response.json([{ id: 7, name: request.headers.get("authorization") }]); };
const auth = { getAuthToken: () => session.token, tokenKey: "session" };
const settings = { API_HOST: "http://localhost" };
const load = loader({
  "./config/settings": settings, "../config/settings": settings, "./modules/auth": auth, "../modules/auth": auth,
  "react-cookies": { default: { save: () => {}, remove: () => {} } },
});
const { api, clearVisitor } = await load(new URL("api.rune.js", src));
const { getTeams, selectTeams, getTeamMembers, selectTeamMembers } = await load(new URL("slices/team.rune.js", src));
const read = async () => {
  await getTeams.run();
  await getTeamMembers.run({ team_id: 1 });
  return [selectTeams()[0].name, selectTeamMembers()[0].name, await api("/team").then(([one]) => one.name)];
};
const kept = async () => [await api.peek("/team"), await api.peek("/team/1/members")].map((one) => one?.data[0].name);
console.log("first ", await read());
console.log("kept, asked by the first       ", await kept());
session.token = "second"; // no sign-out in this tab: the token alone changes
console.log("kept, asked by the second      ", await kept());
console.log("second", await read());
clearVisitor();
console.log("kept after sign-out, the second", await kept());
session.token = "first";
console.log("kept after sign-out, the first ", await kept());
requests = 0;
await Promise.all([getTeams.run(), getTeams.run(), getTeams.run()]);
console.log("three reads at once make", requests, "request");
process.exit(0);
