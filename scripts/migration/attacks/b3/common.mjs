// What the B3 attacks share: the signed-in user, the seed data, and pages of two builds, the port and `master`.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("../../../../server/node_modules/@playwright/test");
export const API = "http://localhost:3201";
export const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

let headers = {};
export const api = async (path, { method = "GET", body } = {}) => {
  const response = await fetch(`${API}${path}`, {
    method, headers: { ...headers, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  return response.json().catch(() => null);
};
const signedIn = await api("/user/login", { method: "POST", body: { email: "owner@example.test", password: "Chartbrew-local-1!" } });
if (!signedIn?.token) throw new Error("no sign-in: seed.mjs, or more than 10 sign-ins in a minute");
headers = { authorization: `Bearer ${signedIn.token}` };
export const user = signedIn;
export const team = (await api("/team")).find((one) => one.name === "Migration team");
export const projects = await api(`/project/team/${team.id}`);
export const project = projects.find((one) => one.name === "Sales dashboard");
export const charts = await api(`/project/${project.id}/chart`);
export const datasets = await api(`/team/${team.id}/datasets`);

export const browser = await chromium.launch({ executablePath: process.env.CB_CHROMIUM });
export async function open(app) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await context.addCookies([{ name: "brewToken", value: signedIn.token, url: app }]);
  await context.route((url) => url.hostname !== "localhost", (route) => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message.slice(0, 160).replaceAll("\n", " ")));
  return { page, context, errors };
}
export const go = (page, path) => page.evaluate((to) => {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, path);
export const text = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ")
  .replace(/\d+ (second|minute|hour)s? ago|a few seconds ago|an? (minute|hour) ago/g, "");
export const quiet = async (page, ms = 700) => {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await wait(ms);
  // Until something shows and stays the same
  for (let i = 0, before = null, now = ""; i < 20 && (!now || now !== before); i += 1) {
    before = now;
    await wait(300);
    now = await text(page);
  }
};
export const short = (url) => url.replace(API, "").replace(/\?.*/, "").replace(/\d+/g, ":n");

const cors = { "access-control-allow-origin": "*" };
export const FAULTS = {
  "500": (route) => route.fulfill({ status: 500, headers: cors, json: { error: "broken" } }),
  "401": (route) => route.fulfill({ status: 401, headers: cors, body: "Unauthorized" }),
  "429": (route) => route.fulfill({ status: 429, headers: { ...cors, "retry-after": "1" }, json: { error: "Too many requests" } }),
  "no network": (route) => route.abort("internetdisconnected"),
  "aborted": (route) => route.abort("aborted"),
  "page of HTML": (route) => route.fulfill({
    status: 200, headers: cors, contentType: "text/html", body: "<html><body>Sign in to the Wi-Fi</body></html>",
  }),
  "no body": (route) => route.fulfill({ status: 204, headers: cors }),
};
