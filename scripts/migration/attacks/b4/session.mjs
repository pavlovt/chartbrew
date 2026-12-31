// B4: the first user leaves and the second comes, in the same browser. Notes what the second is shown of the first, also
// for one frame, and what stays in the storage. Prints one line for each case and build.
//   node session.mjs [port] [master] [case]
import {
  API, browser, call, context, fillSignIn, go, kept, open, other, owner, project, quiet, signIn, team, wait,
} from "./common.mjs";

const [PORT = "http://localhost:3200", MASTER = "http://localhost:3210", only = ""] = process.argv.slice(2).map((one) => one || undefined);
const MARKS = ["Migration team", "Mig Owner", "owner@example.test", "Sales dashboard", "Empty dashboard", "Sales by month", "Sales by region"];
const PAGES = ["/dashboards", "/connections", "/datasets", "/integrations", "/settings/members", "/settings/profile", "/activity"];
const seen = (page) => page.evaluate(() => window.seen).catch(() => "page gone");
const show = (value) => JSON.stringify(value).slice(0, 330);
const storage = async (page) => {
  const { local, session, cookie } = await kept(page);
  const all = JSON.stringify({ local, session });
  return { marks: MARKS.filter((mark) => all.includes(mark)), keys: [...Object.keys(local), ...Object.keys(session)], ofOwner: cookie.includes(owner.token) };
};
const tokenOf = async (made) => {
  const value = decodeURIComponent((await made.cookies()).find(({ name }) => name === "brewToken")?.value || "");
  if (!value) return "none";
  const { id } = JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString() || "{}");
  return id === owner.id ? "first" : id === other.id ? "second" : `user ${id}`;
};
const visit = async (page, pages = PAGES) => {
  for (const path of pages) { await go(page, path); await quiet(page, 250); }
};
// What the last page still shows, a while after the last answer.
const left = async (page) => {
  await go(page, "/datasets"); await quiet(page, 1500);
  const body = await page.locator("body").innerText();
  return MARKS.filter((mark) => body.includes(mark));
};
const signOut = async (page) => {
  await page.getByLabel("User menu").first().click();
  await page.getByRole("menuitem", { name: "Sign out" }).click({ noWaitAfter: true });
};
// `page.late` counts the answers that a slow request still got.
const slow = (page, part, ms) => {
  page.late = 0;
  page.on("requestfinished", (request) => { if (part.test(new URL(request.url()).pathname)) page.late += 1; });
  return page.route((url) => url.href.startsWith(API) && part.test(url.pathname), async (route) => {
    await wait(ms);
    await route.continue().catch(() => {});
  });
};
const start = async (app) => {
  const made = await context(app, owner.token);
  const page = await open(made);
  await page.goto(`${app}/dashboards`);
  await quiet(page, 1000);
  return { made, page };
};
const secondSignsIn = async (page) => {
  await page.locator("input[type=password]").first().waitFor({ timeout: 15000 });
  await signIn("other@example.test"); // waits for the limit of sign-ins
  await page.watch(MARKS);
  await fillSignIn(page, "other@example.test");
  await wait(2500);
};

const cases = {
  async menu(app) {
    const { made, page } = await start(app);
    await visit(page, [`/dashboard/${project.id}`, ...PAGES]);
    await signOut(page);
    await secondSignsIn(page);
    await visit(page);
    const result = { left: await left(page), seen: await seen(page), storage: await storage(page), token: await tokenOf(made), errors: page.failures };
    await made.close();
    return result;
  },
  // The document of the login page takes 2 s, and the answer of a sign-in check comes before it.
  async lateRelog(app) {
    const { made, page } = await start(app);
    await page.route((url) => url.origin === app && url.pathname === "/", async (route) => { await wait(2500); await route.continue(); });
    await slow(page, /relog/, 1200);
    await go(page, "/login"); await wait(300);
    await go(page, "/dashboards"); await wait(500);
    const menu = await page.getByLabel("User menu").count();
    if (!menu) { await made.close(); return "no menu while the check runs"; }
    await signOut(page);
    const straight = await tokenOf(made);
    await wait(5000);
    const result = { straight, after: await tokenOf(made), at: new URL(page.url()).pathname };
    await made.close();
    return result;
  },
  // No reload: an invitation signs the first user out, the second signs in on the page it leads to.
  async invite(app) {
    const { made, page } = await start(app);
    await visit(page, [`/dashboard/${project.id}`, "/connections", "/datasets"]);
    await slow(page, /./, 900);
    await go(page, "/dashboards"); await wait(100);
    await go(page, "/invite?token=none"); await wait(3000);
    const between = await tokenOf(made);
    await secondSignsIn(page);
    await wait(2500);
    await go(page, "/"); await wait(4000);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await visit(page);
    const result = { between, left: await left(page), seen: await seen(page), storage: await storage(page), token: await tokenOf(made), errors: page.failures };
    await made.close();
    return result;
  },
  // No reload: the token is gone, the app finds out at its next check, the second signs in.
  async expired(app) {
    const { made, page } = await start(app);
    await visit(page, [`/dashboard/${project.id}`, "/connections", "/datasets"]);
    await made.clearCookies();
    await go(page, "/b/none"); await quiet(page);
    await go(page, "/dashboards"); await quiet(page, 1500);
    const at = new URL(page.url()).pathname;
    if (at !== "/login") { await made.close(); return `stays at ${at}`; }
    await slow(page, /./, 900);
    await secondSignsIn(page);
    await wait(4000);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await visit(page);
    const result = { left: await left(page), seen: await seen(page), storage: await storage(page), token: await tokenOf(made), errors: page.failures };
    await made.close();
    return result;
  },
  // Another tab signs the first out and the second in. This tab goes on without a reload.
  async otherTab(app) {
    const { made, page } = await start(app);
    const tab = await open(made);
    await tab.goto(`${app}/dashboards`); await quiet(tab, 800);
    await signOut(tab);
    await secondSignsIn(tab);
    page.sent.length = 0;
    await visit(page, [`/dashboard/${project.id}`, ...PAGES]);
    await page.watch(MARKS);
    await visit(page, ["/dashboards", "/connections"]);
    const stays = await seen(page);
    const at = new URL(page.url()).pathname;
    const says = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 90);
    const tokens = [...new Set(page.sent.map(({ token }) => (token?.includes(owner.token) ? "first" : "second")))];
    await page.reload(); await quiet(page, 800);
    await page.watch(MARKS); await visit(page);
    const result = { at, says, stays, tokens, afterReload: await seen(page), otherTab: await seen(tab), errors: page.failures };
    await made.close();
    return result;
  },
  // The same, but this tab never opens a dashboard: its 403 would leave the loading screen.
  async otherTabLists(app) {
    const { made, page } = await start(app);
    const tab = await open(made);
    await tab.goto(`${app}/dashboards`); await quiet(tab, 800);
    await signOut(tab);
    await secondSignsIn(tab);
    page.sent.length = 0;
    await visit(page, PAGES);
    await page.watch(MARKS);
    await visit(page, ["/dashboards", "/datasets", "/connections"]);
    const stays = await seen(page);
    const at = new URL(page.url()).pathname;
    const says = (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 90);
    const tokens = [...new Set(page.sent.map(({ token }) => (token?.includes(owner.token) ? "first" : "second")))];
    await page.reload(); await quiet(page, 800);
    await page.watch(MARKS); await visit(page);
    const result = { at, says, stays, tokens, afterReload: await seen(page), otherTab: await seen(tab), errors: page.failures };
    await made.close();
    return result;
  },
  // The token is renewed by another tab while the requests of this one are on their way.
  async renewed(app) {
    const { made, page } = await start(app);
    await wait(1100);
    const next = (await signIn("owner@example.test")).token; // the relog of the API gives the same token back
    await slow(page, /./, 700);
    await go(page, `/dashboard/${project.id}`); await wait(200);
    await made.addCookies([{ name: "brewToken", value: next, url: app }]);
    await wait(200);
    page.sent.length = 0;
    await go(page, "/connections"); await quiet(page, 1200);
    await go(page, `/dashboard/${project.id}`); await quiet(page, 4000);
    const body = await page.locator("body").innerText();
    const result = {
      differs: next !== owner.token, old: page.sent.filter(({ token }) => token?.includes(owner.token)).map(({ path }) => path),
      sent: page.sent.length, shown: body.includes("Sales dashboard"), charts: await page.locator("canvas").count(), errors: page.failures,
    };
    await made.close();
    return result;
  },
  async twoTabs(app) {
    const { made, page } = await start(app);
    const tab = await open(made);
    const made2 = await call(owner.token, "/project", "POST", { team_id: team.id, name: "B4 before" });
    try {
      await page.goto(`${app}/dashboards`); await quiet(page, 800);
      await tab.goto(`${app}/dashboards`); await quiet(tab, 800);
      await call(owner.token, `/project/${made2.id}`, "PUT", { name: "B4 after" });
      const has = async (one) => ["B4 before", "B4 after"].filter((name) => one.text.includes(name));
      const look = async (one) => has({ text: await one.locator("body").innerText() });
      const straight = await look(page);
      await go(page, "/connections"); await quiet(page); await go(page, "/dashboards"); await quiet(page, 900);
      const back = await look(page);
      await go(page, `/dashboard/${made2.id}`); await quiet(page, 900);
      const inside = await look(page);
      return { straight, back, inside, errors: page.failures };
    } finally {
      await call(owner.token, `/project/${made2.id}`, "DELETE");
      await made.close();
    }
  },
  // The answers for the first team come after the switch to the second.
  async teams(app) {
    const second = await call(owner.token, "/team", "POST", { name: "B4 team" });
    await call(owner.token, `/team/${second.id}/onboarding`, "PATCH", { name: "B4 team", complete: true });
    try {
      const { made, page } = await start(app);
      await visit(page, ["/connections", "/datasets", "/integrations", "/settings/members"]);
      await slow(page, new RegExp(`/team/${team.id}(/|$)`), 2500);
      await go(page, "/connections"); await wait(80); await go(page, "/datasets"); await wait(80); await go(page, "/dashboards"); await wait(80);
      await page.getByLabel(/^Switch team from/).first().click();
      await page.getByRole("menuitem", { name: /B4 team/ }).click();
      await wait(1200);
      const marks = MARKS.slice(3);
      await page.watch(marks);
      await wait(3500);
      const late = await seen(page);
      const answers = page.late;
      await visit(page, ["/connections", "/datasets", "/integrations", "/dashboards"]);
      const connections = await page.getByText("Own database").count();
      const result = { answers, late, seen: await seen(page), connections, active: (await kept(page)).local.__cb_active_team === `${second.id}`, errors: page.failures };
      await made.close();
      return result;
    } finally {
      await call(owner.token, `/team/${second.id}`, "DELETE");
    }
  },
  // The list of dashboards of the first team is still on its way at the switch.
  async teamsAtStart(app) {
    const second = await call(owner.token, "/team", "POST", { name: "B4 team" });
    await call(owner.token, `/team/${second.id}/onboarding`, "PATCH", { name: "B4 team", complete: true });
    const made = await context(app, owner.token);
    try {
      const page = await open(made);
      await page.addInitScript((id) => { window.localStorage.__cb_active_team ??= id; }, team.id);
      await slow(page, new RegExp(`^/project/team/${team.id}$`), 6000);
      await page.goto(`${app}/dashboards`);
      await page.getByLabel(/^Switch team from/).first().click({ timeout: 15000 });
      await page.getByRole("menuitem", { name: /B4 team/ }).click();
      await wait(1500);
      const before = page.late;
      await page.watch(MARKS.slice(3));
      await wait(6500);
      await go(page, "/dashboards"); await quiet(page, 1500);
      const body = await page.locator("body").innerText();
      return { before, answers: page.late, asked: page.sent.map(({ path }) => path).filter((path) => path.includes("/project/team")), at: page.url(), seen: await seen(page), left: MARKS.slice(3).filter((mark) => body.includes(mark)), errors: page.failures };
    } finally {
      await made.close();
      await call(owner.token, `/team/${second.id}`, "DELETE");
    }
  },
};

for (const [name, run] of Object.entries(cases)) {
  if (only && !only.split(",").includes(name)) continue;
  for (const [build, app] of [["port", PORT], ["master", MASTER]]) {
    const result = await run(app).catch((error) => `FAILED ${error.message.split("\n").slice(0, 2).join(" ")}`);
    console.log(name, build, show(result));
  }
}
await browser.close();
