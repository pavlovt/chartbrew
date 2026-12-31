// X18: time to first screen and heap after 200 navigations.
// Run with the API, the seed data and a production build served on 3200: node scripts/migration/measure.mjs
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("../../server/node_modules/@playwright/test");

const APP = "http://localhost:3200";
const API = "http://localhost:3201";

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, options);
  if (!response.ok) throw new Error(`${path} -> ${response.status}`);
  return response.json();
}

const { token } = await api("/user/login", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "owner@example.test", password: "Chartbrew-local-1!" }),
});
const headers = { authorization: `Bearer ${token}` };
const team = (await api("/team", { headers })).find((t) => t.name === "Migration team");
const project = (await api(`/project/team/${team.id}`, { headers })).find((p) => p.name === "Sales dashboard");
const paths = [`/dashboard/${project.id}`, "/datasets", "/connections", "/"];

const browser = await chromium.launch({ executablePath: process.env.CB_CHROMIUM });

async function open() {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addCookies([{ name: "brewToken", value: token, url: APP }]);
  return context.newPage();
}

const times = [];
for (let i = 0; i < 6; i += 1) {
  const page = await open();
  const start = Date.now();
  await page.goto(`${APP}${paths[0]}`);
  await page.locator("canvas").first().waitFor();
  if (i > 0) times.push(Date.now() - start);
  await page.context().close();
}

const page = await open();
const session = await page.context().newCDPSession(page);
async function heap() {
  await session.send("HeapProfiler.collectGarbage");
  return (await session.send("Runtime.getHeapUsage")).usedSize;
}
async function go(path) {
  await page.evaluate((to) => {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
  await page.waitForLoadState("networkidle");
  if (path === paths[0]) await page.locator("canvas").first().waitFor({ timeout: 10000 });
  await page.waitForTimeout(100);
}

await page.goto(`${APP}${paths[0]}`);
await page.locator("canvas").first().waitFor();
for (const path of paths) await go(path);
await go(paths[0]);
const before = await heap();
for (let i = 1; i <= 200; i += 1) await go(paths[i % paths.length]);
const after = await heap();
const charts = await page.locator("canvas").count();
await browser.close();

times.sort((a, b) => a - b);
const mb = (bytes) => (bytes / 1048576).toFixed(1);
process.stdout.write(`first screen ms: median ${times[2]} (runs ${times.join(", ")})\n`);
process.stdout.write(`heap MB: before ${mb(before)}, after 200 navigations ${mb(after)}; charts on the last screen ${charts}\n`);
