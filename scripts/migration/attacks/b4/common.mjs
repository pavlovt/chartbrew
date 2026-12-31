// What the B4 attacks share: the two users of the seed, a page that notes each time something of the first user shows.
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("../../../../server/node_modules/@playwright/test");
export const API = "http://localhost:3201";
export const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
export const PASSWORD = "Chartbrew-local-1!";

export async function call(token, path, method = "GET", body = undefined) {
  const response = await fetch(`${API}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body && JSON.stringify(body),
  });
  return response.json().catch(() => null);
}
// The API takes ten sign-ins in a minute.
export async function signIn(email) {
  for (let i = 0; i < 8; i += 1) {
    const user = await call("", "/user/login", "POST", { email, password: PASSWORD });
    if (user?.token) return user;
    await wait(10000);
  }
  throw new Error("no sign-in: run seed.mjs");
}
export const owner = await signIn("owner@example.test");
export const other = await signIn("other@example.test");
export const teamOf = async (user, name) => (await call(user.token, "/team")).find((team) => team.name === name);
export const team = await teamOf(owner, "Migration team");
export const projects = await call(owner.token, `/project/team/${team.id}`);
export const project = projects.find((one) => one.name === "Sales dashboard");
export const named = async (path) => (await call(owner.token, path)).map((one) => one.name || one.legend).filter(Boolean);

export const browser = await chromium.launch({ executablePath: process.env.CB_CHROMIUM });
export async function context(app, token) {
  const made = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  if (token) await made.addCookies([{ name: "brewToken", value: token, url: app }]);
  await made.route((url) => url.hostname !== "localhost", (route) => route.abort());
  return made;
}
// `watch(marks)` notes each mark that the page shows from then on, also for one frame.
export async function open(made) {
  const page = await made.newPage();
  page.failures = [];
  page.on("pageerror", (error) => page.failures.push(error.message.slice(0, 120)));
  page.sent = [];
  page.on("request", (request) => {
    if (request.url().startsWith(API)) {
      page.sent.push({ path: request.url().slice(API.length), method: request.method(), token: request.headers().authorization });
    }
  });
  page.watch = (marks) => page.evaluate((list) => {
    window.seen = {};
    const look = () => {
      const text = document.body.innerText;
      list.forEach((mark) => { if (text.includes(mark)) window.seen[mark] ??= `${window.location.pathname}`; });
      requestAnimationFrame(look);
    };
    look();
  }, marks);
  return page;
}
export const go = (page, path) => page.evaluate((to) => {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}, path);
export const text = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
export const quiet = async (page, ms = 600) => {
  await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
  await wait(ms);
};
export const kept = (page) => page.evaluate(() => ({
  local: { ...window.localStorage }, session: { ...window.sessionStorage }, cookie: document.cookie,
}));
export async function fillSignIn(page, email) {
  await page.locator("input[type=email]").first().fill(email);
  await page.locator("input[type=password]").first().fill(PASSWORD);
  await page.locator("input[type=password]").first().press("Enter");
}
