// B1 on the real app, with the API and the seed data: node scripts/migration/attacks/b1/app.mjs [address] [part of a name]
// Pages left while their requests run, a route that is not loaded yet, and 10,000 datasets with one changed.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("../../../../server/node_modules/@playwright/test");
const [APP = "http://localhost:3200", only = ""] = process.argv.slice(2);
const API = "http://localhost:3201";
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

const api = async (path, options = {}) => (await fetch(`${API}${path}`, options)).json();
const { token } = await api("/user/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "owner@example.test", password: "Chartbrew-local-1!" }),
});
if (!token) throw new Error("no sign-in: seed.mjs, or more than 10 sign-ins in a minute");
const headers = { authorization: `Bearer ${token}` };
const team = (await api("/team", { headers })).find((t) => t.name === "Migration team");
const project = (await api(`/project/team/${team.id}`, { headers })).find((p) => p.name === "Sales dashboard");
const datasets = await api(`/team/${team.id}/datasets`, { headers });

const browser = await chromium.launch({ executablePath: process.env.CB_CHROMIUM });
async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await context.addCookies([{ name: "brewToken", value: token, url: APP }]);
  const page = await context.newPage();
  const told = new Set();
  page.on("pageerror", (error) => told.add(`page error: ${error.message.slice(0, 200)}`));
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) told.add(`${m.type()}: ${m.text().slice(0, 200).replaceAll("\n", " ")}`); });
  return { page, told };
}
const go = (page, path) => page.evaluate((to) => {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, path);
const main = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").replace(/\d+ (second|minute)s? ago/g, "");

const attacks = {
  // Every page is left at 30, 120 or 300 ms, with answers that take 200 ms, then shown again and compared with a fresh load.
  async "left in flight"() {
    const paths = ["/", "/datasets", "/connections", "/dashboards", "/integrations", "/settings/members", "/settings/team", `/dashboard/${project.id}`];
    const fresh = {};
    for (const path of paths) {
      const { page } = await open();
      await page.goto(`${APP}${path}`);
      await page.waitForLoadState("networkidle");
      await wait(800);
      fresh[path] = await main(page);
      await page.context().close();
    }
    const { page, told } = await open();
    let sent = 0;
    await page.route(`${API}/**`, async (route) => {
      sent += 1;
      await wait(200);
      await route.continue().catch(() => {});
    });
    await page.goto(`${APP}/`);
    await page.waitForLoadState("networkidle");
    const wrong = [];
    for (const delay of [30, 120, 300]) {
      for (let i = 0; i < paths.length * 2; i += 1) {
        await go(page, paths[(i * 3) % paths.length]);
        await wait(delay);
      }
      for (const path of paths) {
        await go(page, path);
        await wait(300);
        await page.waitForLoadState("networkidle");
        await wait(1200);
        const now = await main(page);
        if (now !== fresh[path]) {
          const at = [...now].findIndex((c, i) => c !== fresh[path][i]);
          wrong.push(`${path} after ${delay} ms: "${now.slice(Math.max(0, at - 30), at + 50)}" for "${fresh[path].slice(Math.max(0, at - 30), at + 50)}"`);
        }
      }
    }
    return [`${sent} requests, ${wrong.length} pages of ${paths.length * 3} differ from a fresh load`, ...wrong, ...told];
  },
  // The chunk of the settings page takes 1.5 s; the state changes while the router waits in its transition.
  async "route not loaded"() {
    const { page, told } = await open();
    await page.route(/ManageTeam.*\.jsx?/, async (route) => {
      await wait(1500);
      await route.continue().catch(() => {});
    });
    await page.goto(`${APP}/datasets`);
    await page.getByRole("grid", { name: "Dataset list" }).waitFor();
    await go(page, "/settings/team");
    await wait(200);
    const old = await page.getByRole("grid", { name: "Dataset list" }).isVisible();
    const start = Date.now();
    await page.keyboard.press("Control+k");
    await page.getByRole("dialog").first().waitFor({ timeout: 5000 });
    const opened = Date.now() - start;
    const still = await page.getByRole("grid", { name: "Dataset list", includeHidden: true }).isVisible();
    await page.keyboard.press("Control+k");
    await page.getByRole("heading", { name: "Team settings", exact: true }).waitFor({ timeout: 8000 });
    return [`old page kept ${old}, dialog in ${opened} ms, old page after that change ${still}, new page shown`, ...told];
  },
  async "10,000 datasets"() {
    const { page, told } = await open();
    const [first] = datasets;
    const many = Array.from({ length: 10000 }, (_, i) => ({ ...first, id: 100000 + i, name: `Row ${i}`, legend: `Row ${i}` }));
    await page.addInitScript(() => {
      const real = window.fetch;
      window.answered = {};
      window.fetch = async (...args) => {
        const response = await real(...args);
        const url = args[0].url || `${args[0]}`;
        if (/\/datasets(\/\d+)?$/.test(url)) window.answered[args[0].method || args[1]?.method || "GET"] ??= performance.now();
        return response;
      };
      window.shown = (text) => new Promise((done) => {
        const look = () => {
          if (document.querySelector("[role=grid]")?.textContent.includes(text)) done(performance.now());
          else requestAnimationFrame(look);
        };
        look();
      });
    });
    await page.route(/\/team\/\d+\/datasets$/, (route) => route.fulfill({ json: many, headers: { "access-control-allow-origin": "*" } }));
    await page.route(/\/datasets\/\d+$/, (route) => (route.request().method() === "PUT"
      ? route.fulfill({ json: { ...many[0], name: "Changed", legend: "Changed" }, headers: { "access-control-allow-origin": "*" } })
      : route.fallback()));
    const lists = [];
    const changes = [];
    for (let i = 0; i < 5; i += 1) {
      await page.goto(`${APP}/datasets`);
      const at = await page.evaluate(() => window.shown("Row 0"));
      lists.push(at - await page.evaluate(() => window.answered.GET));
      await page.waitForLoadState("networkidle");
      const grid = page.getByRole("grid", { name: "Dataset list" });
      await grid.getByRole("row").filter({ hasText: "Row 0" }).first().getByRole("button").last().click();
      await page.getByRole("menuitem", { name: "Edit tags" }).click();
      const shown = page.evaluate(() => window.shown("Changed"));
      await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
      changes.push(await shown - await page.evaluate(() => window.answered.PUT));
    }
    const median = (list) => `${list.sort((a, b) => a - b)[2].toFixed(0)} ms (${list.map((n) => n.toFixed(0)).join(", ")})`;
    return [`answer to list on screen ${median(lists)}, answer of a save to the changed row ${median(changes)}`, ...told];
  },
};

for (const [name, attack] of Object.entries(attacks)) {
  if (!name.includes(only)) continue;
  const lines = await attack().catch((error) => [`FAILED ${error.message.slice(0, 400)}`]);
  process.stdout.write(`${name}: ${lines.join("\n    ")}\n`);
}
await browser.close();
