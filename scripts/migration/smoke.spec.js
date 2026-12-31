// Needs the running app and the data from seed.mjs. Everything created here is named "Smoke ..." and removed again.
const { randomUUID } = require("node:crypto");
const { test: base, expect } = require("../../server/node_modules/@playwright/test");

const API = process.env.SEED_API || "http://localhost:3201";
const PASSWORD = "Chartbrew-local-1!"; // the local test password from seed.mjs
const OWNER = { email: "owner@example.test", team: "Migration team" };
const OTHER = { email: "other@example.test", team: "Other team" };
const PREFIX = "Smoke ";
const SIGNED_OUT = { cookies: [], origins: [] };

// Failed responses the app produces today in normal use
const KNOWN_FAILURES = [
  // Every page except /login tries to restore the session, also for signed-out visitors
  { method: "POST", path: /^\/user\/relog$/, status: 401 },
  // Sign-in is limited to 10 per minute; the helpers below wait and try again
  { method: "POST", path: /^\/user\/login$/, status: 429 },
];

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const unique = (kind) => `${PREFIX}${kind} ${Date.now().toString(36)}`;

async function call(token, method, path, body) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${path} -> ${response.status} ${text.slice(0, 300)}`);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function apiSession({ email, team: teamName }) {
  const signIn = () => fetch(`${API}/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  let response = await signIn();
  while (response.status === 429) {
    await wait(10000);
    response = await signIn();
  }
  if (!response.ok) throw new Error(`Could not sign in ${email}: ${response.status}. Was seed.mjs run?`);
  const { token } = await response.json();
  const team = (await call(token, "GET", "/team")).find((item) => item.name === teamName);
  if (!team) throw new Error(`Team "${teamName}" is missing. Was seed.mjs run?`);
  return { token, team, teamId: team.id };
}

async function sweep({ token, teamId }) {
  const smokeItems = async (path) => (await call(token, "GET", path)).filter(({ name }) => name?.startsWith(PREFIX));

  const projects = await smokeItems(`/project/team/${teamId}`);
  // The API refuses to delete a pinned dashboard
  const user = projects.length > 0 ? await call(token, "POST", "/user/relog") : null;
  for (const { id } of projects) {
    const pins = user.PinnedDashboards.filter((pin) => pin.project_id === id);
    for (const pin of pins) await call(token, "DELETE", `/user/${user.id}/pin/${pin.id}`);
    // Nor one that still has shared filters or share links
    for (const [list, item] of [["dashboard-filters", "dashboard-filter"], ["share/policy", "share/policy"]]) {
      for (const child of await call(token, "GET", `/project/${id}/${list}`)) {
        await call(token, "DELETE", `/project/${id}/${item}/${child.id}`);
      }
    }
    await call(token, "DELETE", `/project/${id}`);
  }
  for (const { id, DataRequests: requests } of await smokeItems(`/team/${teamId}/datasets`)) {
    // Deleting a dataset leaves its data requests in the database
    for (const request of requests) await call(token, "DELETE", `/team/${teamId}/datasets/${id}/dataRequests/${request.id}`);
    await call(token, "DELETE", `/team/${teamId}/datasets/${id}`);
  }
  for (const { id } of await smokeItems(`/team/${teamId}/connections`)) {
    await call(token, "DELETE", `/team/${teamId}/connections/${id}`);
  }
  // A flow that fails half way leaves these behind
  for (const kind of ["template", "integration"]) {
    for (const { id } of await smokeItems(`/team/${teamId}/${kind}`)) {
      await call(token, "DELETE", `/team/${teamId}/${kind}/${id}`);
    }
  }
}

const test = base.extend({
  owner: [async ({}, use) => {
    const session = await apiSession(OWNER);
    await sweep(session);
    await use(session);
  }, { scope: "worker", timeout: 120000 }],

  other: [async ({}, use) => {
    const session = await apiSession(OTHER);
    await sweep(session);
    await use(session);
    await sweep(session);
  }, { scope: "worker", timeout: 120000 }],

  // Tests start signed in as the owner, in the seeded team
  storageState: async ({ owner, baseURL }, use) => {
    await use({
      cookies: [{
        name: "brewToken", value: owner.token, domain: new URL(baseURL).hostname, path: "/",
        expires: -1, httpOnly: false, secure: false, sameSite: "Lax",
      }],
      origins: [{ origin: baseURL, localStorage: [{ name: "__cb_active_team", value: `${owner.teamId}` }] }],
    });
  },

  // Fails a test on page errors and on failed API responses, then removes what the test created
  guard: [async ({ context, owner }, use) => {
    const problems = [];
    const allowed = [...KNOWN_FAILURES];
    const watch = (target) => {
      target.on("weberror", (event) => problems.push(`page error: ${event.error().stack || event.error()}`));
      target.on("response", (response) => {
        if (response.status() < 400 || !response.url().startsWith(API)) return;
        const method = response.request().method();
        const path = new URL(response.url()).pathname;
        const known = allowed.some((item) => item.method === method
          && item.status === response.status() && item.path.test(path));
        if (!known) problems.push(`${method} ${path} -> ${response.status()}`);
      });
    };
    watch(context);
    await use({ watch, allow: (method, path, status) => allowed.push({ method, path, status }) });
    const found = [...problems];
    await sweep(owner);
    expect(found, "page errors and failed API responses").toEqual([]);
  }, { auto: true }],
});

const createDashboard = ({ token, teamId }, name) => call(token, "POST", "/project", { name, team_id: teamId });

async function createDataset({ token, teamId }, name, projectIds = []) {
  const connections = await call(token, "GET", `/team/${teamId}/connections`);
  return call(token, "POST", `/team/${teamId}/datasets/quick-create`, {
    name,
    draft: false,
    project_ids: projectIds,
    xAxis: "root[].region",
    yAxis: "root[].total",
    yAxisOperation: "sum",
    dataRequests: [{
      connection_id: connections.find((item) => item.name === "Own database").id,
      query: "SELECT region, sum(amount)::int AS total FROM mig_sales GROUP BY region ORDER BY region",
    }],
  });
}

async function createDashboardWithChart(session, name, chartName) {
  const project = await createDashboard(session, name);
  const dataset = await createDataset(session, unique("data"), [project.id]);
  const chart = await call(session.token, "POST", `/project/${project.id}/chart/quick-create`, {
    name: chartName,
    type: "bar",
    draft: false,
    onReport: true,
    chartDatasetConfigs: [{ dataset_id: dataset.id }],
  });
  await call(session.token, "POST", `/project/${project.id}/chart/${chart.id}/query`, {});
  return project;
}

async function submitSignIn(page, email, password) {
  await page.getByPlaceholder("Email address").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await expect(async () => {
    const response = page.waitForResponse((item) => item.url() === `${API}/user/login`
      && item.request().method() === "POST", { timeout: 15000 });
    await page.getByRole("button", { name: "Login", exact: true }).click();
    expect((await response).status(), "sign-in limit").not.toBe(429);
  }).toPass({ intervals: [10000], timeout: 80000 });
}

const sidebar = (page) => page.getByRole("complementary");
const userMenu = (page) => page.getByRole("button", { name: "User menu" });
const goTo = (page, section) => sidebar(page).getByRole("button", { name: section, exact: true }).click();

async function signOut(page) {
  await userMenu(page).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
}

// The sidebar repeats dashboard names, so a card is found by its own options button
const options = (page, name) => page.getByRole("button", { name: `Open options for ${name}`, exact: true });
const card = (page, name) => page.getByRole("button").filter({ has: options(page, name) });

async function expectChart(page, name) {
  const chartCard = page.locator(".card").filter({ has: page.getByText(name, { exact: true }) });
  // Charts are only drawn once they are scrolled into view
  await chartCard.scrollIntoViewIfNeeded();
  // ECharts names a drawn chart after its data: "... The data is as follows: the data for east is ..."
  const chart = chartCard.getByRole("img", { name: /The data is as follows: the data for \S+ is / });
  await expect(chart).toBeVisible();
  await expect.poll(() => chart.evaluate((element) => (
    Boolean(element.querySelector("svg path")) || [...element.querySelectorAll("canvas")].some((canvas) => (
      canvas.width > 0 && canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)
    ))
  )), { message: `"${name}" is drawn` }).toBe(true);
}

test.describe("signed out", () => {
  test.use({ storageState: SIGNED_OUT });

  test("a wrong password is refused, the right one opens the workspace", async ({ page, owner, guard }) => {
    guard.allow("POST", /^\/user\/login$/, 401); // the wrong password below
    await page.goto("/login");
    await page.evaluate((id) => localStorage.setItem("__cb_active_team", `${id}`), owner.teamId);
    await submitSignIn(page, OWNER.email, "not-the-password");
    await expect(page.getByText("Wrong email or password")).toBeVisible();

    await submitSignIn(page, OWNER.email, PASSWORD);
    await expect(userMenu(page)).toContainText(OWNER.email);
    await page.reload();
    await expect(userMenu(page)).toContainText(OWNER.email);
  });

  test("a dashboard link asks for sign-in and then opens the dashboard", async ({ page, owner }) => {
    const projects = await call(owner.token, "GET", `/project/team/${owner.teamId}`);
    const { id } = projects.find((item) => item.name === "Sales dashboard");
    await page.goto("/login");
    await page.evaluate((teamId) => localStorage.setItem("__cb_active_team", `${teamId}`), owner.teamId);
    await page.goto(`/dashboard/${id}`);
    await expect(page).toHaveURL(/\/login/);
    await submitSignIn(page, OWNER.email, PASSWORD);
    await expect(page).toHaveURL(new RegExp(`/dashboard/${id}`));
    await expect(page.getByRole("link", { name: "Region bars", exact: true })).toBeVisible();
  });
});

test("dashboards can be searched", async ({ page }) => {
  await page.goto("/dashboards");
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await expect(options(page, "Empty dashboard")).toBeVisible();

  const search = page.getByPlaceholder("Search dashboards");
  await search.fill("sales");
  await expect(options(page, "Empty dashboard")).toBeHidden();
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await search.fill("no such dashboard");
  await expect(page.getByText("No dashboards here")).toBeVisible();
  await search.fill("");
  await expect(options(page, "Empty dashboard")).toBeVisible();
});

test("a dashboard can be created", async ({ page }) => {
  const name = unique("new");
  await page.goto("/dashboards");
  await page.getByRole("button", { name: "Create dashboard", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Dashboard name").fill(name);
  await dialog.getByRole("button", { name: "Create dashboard", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard\/\d+/);

  await goTo(page, "Dashboards");
  await expect(options(page, name)).toBeVisible();
});

test("a dashboard can be renamed", async ({ page, owner }) => {
  const name = unique("before");
  const renamed = unique("after");
  const { id } = await createDashboard(owner, name);
  await page.goto(`/dashboard/${id}/settings`);
  const field = page.getByLabel("Dashboard name", { exact: true });
  await expect(field).toHaveValue(name);
  await field.fill(renamed);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Dashboard updated.")).toBeVisible();

  await goTo(page, "Dashboards");
  await expect(options(page, renamed)).toBeVisible();
  await expect(options(page, name)).toBeHidden();
  await page.reload();
  await expect(options(page, renamed)).toBeVisible();
});

async function deleteFromList(page, name) {
  await options(page, name).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Are you sure you want to delete the dashboard?" });
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  // An open dialog hides the page behind it from role selectors
  await expect(dialog).toBeHidden();
}

test("a dashboard can be deleted", async ({ page, owner }) => {
  const name = unique("old");
  await createDashboard(owner, name);
  await page.goto("/dashboards");
  await deleteFromList(page, name);
  await expect(options(page, name)).toBeHidden();
  await page.reload();
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await expect(options(page, name)).toBeHidden();
});

test("a pinned dashboard stays pinned after a reload", async ({ page, owner }) => {
  const name = unique("pin");
  await createDashboard(owner, name);
  const pin = card(page, name).getByRole("button", { name: `Pin ${name}`, exact: true });
  const unpin = card(page, name).getByRole("button", { name: `Unpin ${name}`, exact: true });
  // A pin made while the page still loads can get lost, see the next test
  await page.goto("/dashboards", { waitUntil: "networkidle" });
  await pin.click();
  await expect(unpin).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await unpin.click();
  await expect(pin).toBeVisible();
  await page.reload();
  await expect(pin).toBeVisible();
});

test("a dashboard pinned while the page still loads is shown as pinned", async ({ page, owner }) => {
  test.fail(true, "App bug: the page restores the session twice, and the later answer overwrites a pin made in between");
  const name = unique("early");
  await createDashboard(owner, name);
  let restores = 0;
  let release;
  const pinned = new Promise((resolve) => { release = resolve; });
  await page.route(`${API}/user/relog`, async (route) => {
    restores += 1;
    const isSecond = restores === 2;
    const response = await route.fetch();
    if (isSecond) await pinned;
    await route.fulfill({ response });
  });
  await page.goto("/dashboards");
  const saved = page.waitForResponse((item) => item.url().endsWith("/pin") && item.request().method() === "POST");
  await card(page, name).getByRole("button", { name: `Pin ${name}`, exact: true }).click();
  expect((await saved).status()).toBe(200);
  const unpin = card(page, name).getByRole("button", { name: `Unpin ${name}`, exact: true });
  await expect(unpin).toBeVisible();
  release();
  await page.unrouteAll({ behavior: "wait" });
  await page.waitForLoadState("networkidle");
  await expect(unpin, "still pinned after the session is restored").toBeVisible({ timeout: 5000 });
});

test("a pinned dashboard can be deleted", async ({ page, owner }) => {
  test.fail(true, "App bug: the API answers 400 because the pin still refers to the dashboard");
  const name = unique("pinned");
  const { id } = await createDashboard(owner, name);
  const user = await call(owner.token, "POST", "/user/relog");
  await call(owner.token, "POST", `/user/${user.id}/pin`, { project_id: id });
  await page.goto("/dashboards");
  await deleteFromList(page, name);
  await page.reload();
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await expect(options(page, name), "the dashboard is gone").toBeHidden();
});

test("charts are drawn, and do not leak into another dashboard", async ({ page }) => {
  await page.goto("/dashboards");
  await card(page, "Sales dashboard").getByRole("link", { name: "Sales dashboard" }).click();
  await expectChart(page, "Region bars");
  await expectChart(page, "Monthly line");
  await expectChart(page, "Region share");
  await expect(page.getByText("Could not load this chart.")).toHaveCount(0);

  await goTo(page, "Dashboards");
  await card(page, "Empty dashboard").getByRole("link", { name: "Empty dashboard" }).click();
  await expect(page.getByRole("heading", { name: /What would you like to chart|Create your first chart|Connect your data/ }))
    .toBeVisible();
  await expect(page.getByText("Region bars", { exact: true })).toHaveCount(0);
});

test("a chart can be renamed in the editor", async ({ page, owner }) => {
  const chartName = unique("chart");
  const renamed = unique("title");
  const project = await createDashboardWithChart(owner, unique("board"), chartName);
  await page.goto(`/dashboard/${project.id}`);
  await page.getByRole("link", { name: chartName, exact: true }).click();
  await expect(page).toHaveURL(/\/chart\/\d+\/edit/);
  await page.getByRole("link", { name: chartName, exact: true }).click();
  await page.getByRole("textbox", { name: "Chart title" }).fill(renamed);
  await page.getByRole("button", { name: "Save chart title" }).click();
  await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Back to dashboard" }).click();
  await expect(page.getByRole("link", { name: renamed, exact: true })).toBeVisible();
  await expect(page.getByText(chartName, { exact: true })).toHaveCount(0);
  await page.reload();
  await expectChart(page, renamed);
});

test("datasets can be searched, paged and opened", async ({ page, owner }) => {
  const group = unique("page");
  for (let index = 1; index <= 26; index += 1) await createDataset(owner, `${group} no ${index}`);
  await page.goto("/datasets");
  const list = page.getByRole("grid", { name: "Dataset list" });
  const names = list.getByText(group);
  const search = page.getByPlaceholder("Search datasets");
  await search.fill(group);
  await expect(page.getByText("Showing 1-25 of 26 datasets")).toBeVisible();
  await expect(names).toHaveCount(25);
  await page.getByLabel("Dataset list pagination").getByText("2", { exact: true }).click();
  await expect(page.getByText("Showing 26-26 of 26 datasets")).toBeVisible();
  await expect(names).toHaveCount(1);

  await search.fill("no such dataset");
  await expect(page.getByText("No results found")).toBeVisible();
  await search.fill("Sales by region");
  await list.getByText("Sales by region", { exact: true }).click();
  await expect(page).toHaveURL(/\/datasets\/\d+/);
  await expect(page.getByText("Sales by region", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Save dataset", exact: true })).toBeVisible();
});

test("selected datasets can be deleted", async ({ page, owner }) => {
  const group = unique("pick");
  await createDataset(owner, `${group} gone`);
  await createDataset(owner, `${group} kept`);
  await page.goto("/datasets");
  const list = page.getByRole("grid", { name: "Dataset list" });
  await page.getByPlaceholder("Search datasets").fill(group);
  await page.getByRole("button", { name: "Select datasets" }).click();
  await list.getByText(`${group} gone`, { exact: true }).click();
  await expect(list.getByRole("checkbox", { name: `Select ${group} gone` })).toBeChecked();
  await expect(list.getByRole("checkbox", { name: `Select ${group} kept` })).not.toBeChecked();
  await page.getByRole("button", { name: "Delete selected" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete selected" }).click();
  await expect(page.getByText("Datasets deleted successfully")).toBeVisible();
  await expect(list.getByText(`${group} kept`, { exact: true })).toBeVisible();
  await expect(list.getByText(`${group} gone`, { exact: true })).toHaveCount(0);
});

const createConnection = ({ token, teamId }, name) => call(token, "POST", `/team/${teamId}/connections`, {
  name, type: "postgres", subType: "postgres", host: "127.0.0.1", port: "3232", dbName: "smoke", username: "smoke", password: "smoke",
});

test("connections can be searched and renamed", async ({ page, owner, guard }) => {
  // App bug, asserted on its own in the next test
  guard.allow("POST", /^\/team\/\d+\/connections\/\d+\/files$/, 400);
  // The form accepts connection names of at most 24 characters
  const name = unique("db");
  const renamed = unique("dbx");
  await createConnection(owner, name);
  await page.goto("/connections");
  const link = (text) => page.getByRole("link", { name: text, exact: true });
  await expect(link("Own database")).toBeVisible();
  await page.getByPlaceholder("Search connections").fill(name);
  await expect(link("Own database")).toBeHidden();
  await link(name).click();

  const field = page.getByLabel("Name your connection");
  await expect(field).toHaveValue(name);
  await field.fill(renamed);
  await page.getByRole("button", { name: "Save connection", exact: true }).click();
  await expect(page.getByText("Connection saved successfully")).toBeVisible();
  await goTo(page, "Connections");
  await expect(link(renamed)).toBeVisible();
  await expect(link(name)).toHaveCount(0);
});

test("saving a connection without certificates makes no failing request", async ({ page, owner }) => {
  test.fail(true, "App bug: the form uploads its empty certificate fields and the API answers 400");
  const { id } = await createConnection(owner, unique("ssl"));
  await page.goto(`/connections/${id}`);
  await page.getByRole("button", { name: "Save connection", exact: true }).click();
  await expect(page.getByText("Connection saved successfully")).toBeVisible();
  // The guard fails this test on the refused upload
});

test("a team setting survives a reload", async ({ page, owner }) => {
  const team = (await call(owner.token, "GET", "/team")).find((item) => item.id === owner.teamId);
  const initial = Boolean(team.allowReportExport);
  const setting = page.getByRole("switch", { name: "Allow public exports" });
  try {
    await page.goto("/settings/team");
    await expect(page.getByRole("heading", { name: "Team settings", exact: true })).toBeVisible();
    await expect(setting).toBeChecked({ checked: initial });
    await setting.press("Space");
    await expect(page.getByText("Report export settings updated")).toBeVisible();
    await expect(setting).toBeChecked({ checked: !initial });
    await page.reload();
    await expect(setting).toBeChecked({ checked: !initial });
  } finally {
    await call(owner.token, "PUT", `/team/${owner.teamId}`, { allowReportExport: initial });
  }
});

test("team members are listed", async ({ page }) => {
  await page.goto("/settings/team/members");
  await expect(page.getByRole("heading", { name: "Team members", exact: true })).toBeVisible();
  const members = page.getByRole("grid", { name: "Team members" });
  await expect(members.getByText(OWNER.email)).toBeVisible();
  await expect(members.getByText("Team Owner")).toBeVisible();
  await expect(members.getByText(OTHER.email)).toHaveCount(0);
});

test("two tabs share changes and the session", async ({ page, context, owner }) => {
  const name = unique("tab");
  const renamed = unique("tabs");
  const { id } = await createDashboard(owner, name);
  const second = await context.newPage();
  await second.goto("/dashboards");
  await expect(options(second, name)).toBeVisible();

  await page.goto(`/dashboard/${id}/settings`);
  const field = page.getByLabel("Dashboard name", { exact: true });
  await expect(field).toHaveValue(name);
  await field.fill(renamed);
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("Dashboard updated.")).toBeVisible();
  await second.reload();
  await expect(options(second, renamed)).toBeVisible();
  await expect(options(second, name)).toBeHidden();

  await signOut(page);
  await second.reload();
  await expect(second).toHaveURL(/\/login/);
});

test("the next user does not see the previous user's data", async ({ page, other }) => {
  const name = unique("other");
  await createDashboard(other, name);
  await page.goto("/dashboards");
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await signOut(page);

  await page.evaluate((id) => localStorage.setItem("__cb_active_team", `${id}`), other.teamId);
  await submitSignIn(page, OTHER.email, PASSWORD);
  await expect(userMenu(page)).toContainText(OTHER.email);
  await goTo(page, "Dashboards");
  await expect(options(page, name)).toBeVisible();
  await expect(page.getByText("Sales dashboard", { exact: true })).toHaveCount(0);
  await goTo(page, "Connections");
  await expect(page.getByText("No connections found")).toBeVisible();
  await expect(page.getByText("Own database", { exact: true })).toHaveCount(0);
});

test("a shared report opens for visitors until sharing is turned off", async ({ page, browser, baseURL, owner, guard }) => {
  const name = unique("report");
  const chartName = unique("shown");
  const created = await createDashboardWithChart(owner, name, chartName);
  const { brewName } = await call(owner.token, "GET", `/project/${created.id}`);

  await page.goto(`/report/${brewName}/edit`);
  await page.getByRole("complementary", { name: "Report editor" }).getByRole("button", { name: "Share", exact: true }).click();
  const drawer = page.getByRole("dialog").filter({ hasText: "Sharing settings" });
  const sharing = drawer.getByRole("switch", { name: "Allow sharing" });
  await expect(sharing).not.toBeChecked();
  await sharing.press("Space");
  await expect(sharing).toBeChecked();
  await drawer.getByRole("button", { name: "New Link" }).click();
  const popup = page.waitForEvent("popup");
  await drawer.getByRole("button", { name: "Open direct link in new tab" }).click();
  const shared = await popup;
  await shared.waitForURL(/[?&]token=.+/);
  const link = shared.url();
  await shared.close();

  const visitorContext = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  guard.watch(visitorContext);
  // The report page also asks for the full project, which visitors may not read
  guard.allow("GET", /^\/project\/\d+$/, 401);
  try {
    const visitor = await visitorContext.newPage();
    await visitor.goto(link);
    await expect(visitor.getByRole("heading", { name, exact: true })).toBeVisible();
    await expectChart(visitor, chartName);

    // Refused once sharing is off
    guard.allow("GET", new RegExp(`^/project/(dashboard/${brewName}|${brewName}/report)$`), 401);
    await sharing.press("Space");
    await expect(sharing).not.toBeChecked();
    await visitor.goto(link);
    await expect(visitor).toHaveURL(/\/login/);
  } finally {
    await visitorContext.close();
    const policies = await call(owner.token, "GET", `/project/${created.id}/share/policy`);
    for (const policy of policies) {
      await call(owner.token, "DELETE", `/project/${created.id}/share/policy/${policy.id}`);
    }
  }
});

// Added with the first slice that moved to rune files (C2)
test("saved queries can be saved, renamed, updated and deleted, and failures are shown", async ({ page, owner, guard }) => {
  const name = unique("query");
  const renamed = unique("queries");
  const dataset = (await call(owner.token, "GET", `/team/${owner.teamId}/datasets`)).find((item) => item.name === "Sales by region");
  const lists = /\/team\/\d+\/savedQuery\?type=/;
  const dialog = page.getByRole("dialog");
  const popover = page.getByRole("dialog", { name: "Saved queries" });
  const open = () => page.getByRole("button", { name: "Saved queries" }).click();
  const close = () => page.keyboard.press("Escape");

  await page.goto(`/datasets/${dataset.id}`);
  const asked = page.waitForRequest((request) => lists.test(request.url()));
  await open();
  const listUrl = new URL((await asked).url());
  const stored = () => call(owner.token, "GET", `${listUrl.pathname}${listUrl.search}`);
  for (const { id, summary } of await stored()) {
    if (summary.startsWith(PREFIX)) await call(owner.token, "DELETE", `${listUrl.pathname}/${id}`);
  }
  await expect(popover.getByRole("button", { name: "Save as new" })).toBeVisible();

  await popover.getByRole("button", { name: "Save as new" }).click();
  await dialog.getByLabel("Query name").fill(name);
  await dialog.getByRole("button", { name: "Save query" }).click();
  await expect(page.getByText("Query saved")).toBeVisible();
  await open();
  await expect(popover.getByRole("button", { name, exact: true })).toBeVisible();
  // The query that was just saved is the selected one
  await expect(popover.getByRole("button", { name: "Update query" })).toBeVisible();

  await popover.getByRole("button", { name: `Rename ${name}` }).click();
  await dialog.getByLabel("Query name").fill(renamed);
  await dialog.getByRole("button", { name: "Save query" }).click();
  await expect(dialog.getByLabel("Query name")).toBeHidden();
  await open();
  await expect(popover.getByRole("button", { name: renamed, exact: true })).toBeVisible();
  await expect(popover.getByRole("button", { name, exact: true })).toHaveCount(0);
  await popover.getByRole("button", { name: "Update query" }).click();
  await expect(page.getByText("Saved query updated")).toBeVisible();
  expect((await stored()).map((item) => item.summary)).toContain(renamed);

  // A list that cannot be loaded says so, keeps what it had and can be asked for again
  guard.allow("GET", /^\/team\/\d+\/savedQuery$/, 500);
  guard.allow("POST", /^\/team\/\d+\/savedQuery$/, 500);
  await close();
  await page.route(lists, (route) => route.fulfill({ status: 500, body: "no" }));
  await open();
  await expect(popover.getByText("Could not load saved queries. Try again.")).toBeVisible();
  await expect(popover.getByRole("button", { name: renamed, exact: true })).toBeVisible();
  await page.unroute(lists);
  await popover.getByRole("button", { name: "Reload queries" }).click();
  await expect(popover.getByText("Could not load saved queries. Try again.")).toBeHidden();
  await expect(popover.getByRole("button", { name: renamed, exact: true })).toBeVisible();

  // A query that cannot be saved leaves the form open with the reason
  await page.route(/\/team\/\d+\/savedQuery$/, (route) => route.fulfill({ status: 500, body: "no" }));
  await popover.getByRole("button", { name: "Save as new" }).click();
  await dialog.getByLabel("Query name").fill(unique("lost"));
  await dialog.getByRole("button", { name: "Save query" }).click();
  await expect(dialog.getByText("Could not save the query. Try again.")).toBeVisible();
  await page.unroute(/\/team\/\d+\/savedQuery$/);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await open();
  await popover.getByRole("button", { name: `Delete ${renamed}` }).click();
  await dialog.getByRole("button", { name: "Delete saved query" }).click();
  await expect(dialog.getByText("Delete saved query?")).toBeHidden();
  await open();
  await expect(popover.getByRole("button", { name: "Save as new" })).toBeVisible();
  await expect(popover.getByRole("button", { name: renamed, exact: true })).toHaveCount(0);
  expect((await stored()).map((item) => item.summary)).not.toContain(renamed);
});

test("the sidebar stays collapsed after a reload, and the feedback form and the chat open and close", async ({ page }) => {
  const layout = page.locator(".dashboard");
  const toggle = page.locator(".sticky.top-0 button").first();
  const stored = () => page.evaluate(() => window.localStorage.getItem("_cb_sidebar_state"));

  await page.goto("/dashboards");
  await expect(layout).toHaveAttribute("data-sidebar-collapsed", "false");
  await toggle.click();
  await expect(layout).toHaveAttribute("data-sidebar-collapsed", "true");
  expect(await stored()).toBe("true");
  await page.reload();
  await expect(layout).toHaveAttribute("data-sidebar-collapsed", "true");
  await toggle.click();
  await expect(layout).toHaveAttribute("data-sidebar-collapsed", "false");
  expect(await stored()).toBe("false");

  await page.getByRole("button", { name: "Resources" }).click();
  await page.getByRole("menuitem", { name: "Feedback" }).click();
  await expect(page.getByText("Your Comments")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText("Your Comments")).toBeHidden();

  await page.getByRole("button", { name: "Ask your data" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("a dashboard template can be saved, listed and deleted", async ({ page, owner }) => {
  const name = unique("template");
  const project = await createDashboardWithChart(owner, unique("board"), unique("chart"));
  await page.goto(`/dashboard/${project.id}`);
  await page.getByRole("button", { name: "Dashboard actions" }).click();
  await page.getByRole("menuitem", { name: "Create a template" }).click();
  await page.getByRole("textbox", { name: "Enter a name for the template" }).fill(name);
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("The template was saved successfully")).toBeVisible();

  // The answers are held back, so that the loader in place of the list is seen
  await goTo(page, "Dashboards");
  await page.route(/\/team\/\d+\/template(\/\d+)?$/, async (route) => {
    await wait(3000);
    await route.continue();
  });
  await page.getByRole("button", { name: /^Create/ }).click();
  const form = page.getByRole("dialog").first();
  await form.getByRole("textbox", { name: "Dashboard name" }).fill(unique("board"));
  await form.getByRole("tab", { name: "Create from template" }).click();
  await expect(form.getByRole("status", { name: "Loading" })).toBeVisible();
  await form.getByRole("button", { name }).click();
  await form.getByRole("button", { name: "Delete template" }).click();
  await page.getByRole("dialog", { name: /delete this template/ }).getByRole("button", { name: "Delete template" }).click();
  await expect(form.getByRole("status", { name: "Loading" })).toBeVisible();
  await expect(form.getByRole("status", { name: "Loading" })).toHaveCount(0);
  await expect(form.getByText(name)).toHaveCount(0);
});

test("a chart alert can be created, updated and deleted", async ({ page, owner }) => {
  const chartName = unique("chart");
  const project = await createDashboardWithChart(owner, unique("board"), chartName);
  await page.goto(`/dashboard/${project.id}`);
  await expectChart(page, chartName);
  await page.locator(".chart-settings-tutorial").first().click();
  await page.getByRole("menuitem", { name: "Alerts" }).click();
  const alerts = page.getByRole("dialog", { name: "Alerts" });
  await alerts.getByRole("link", { name: "Set up alerts" }).click();
  await page.getByRole("button", { name: /Select an alert type|Alert type/ }).click();
  await page.getByRole("option", { name: "When value is above a threshold" }).click();
  await page.getByRole("button", { name: "Create alert" }).click();

  const saved = alerts.getByRole("button", { name: /Above threshold/ });
  await expect(saved).toBeVisible();
  await saved.click();
  await page.getByRole("button", { name: "Update alert" }).click();
  await expect(page.getByRole("button", { name: "Update alert" })).toHaveCount(0);
  await saved.click();
  await page.getByRole("dialog").last().locator("button.button--danger-soft").click();
  await expect(alerts.getByRole("link", { name: "Set up alerts" })).toBeVisible();
});

test("a webhook can be created, updated, opened by its address and deleted", async ({ page, owner }) => {
  const name = unique("hook");
  const renamed = unique("hook2");
  await page.goto("/integrations");
  await page.getByRole("button", { name: "Add a new webhook" }).click();
  await page.getByPlaceholder("Webhook name").fill(name);
  await page.getByPlaceholder("Webhook URL").fill("https://example.test/hook");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const list = page.getByRole("grid", { name: "Webhook integrations" });
  await expect(list.getByText(name)).toBeVisible();

  await list.getByRole("row").filter({ hasText: name }).getByRole("button").first().click();
  await page.getByPlaceholder("Webhook name").fill(renamed);
  await page.getByRole("button", { name: "Update", exact: true }).click();
  await expect(list.getByText(renamed)).toBeVisible();
  await expect(list.getByText(name)).toHaveCount(0);

  const integrations = await call(owner.token, "GET", `/team/${owner.teamId}/integration`);
  await page.goto(`/integrations/${integrations.find((item) => item.name === renamed).id}`);
  await expect(page.getByRole("heading", { name: "Webhook Integration" })).toBeVisible();

  await page.goto("/integrations");
  await list.getByRole("row").filter({ hasText: renamed }).getByRole("button").last().click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(list.getByText(renamed)).toHaveCount(0);
});

test("a chart template shows the refusal of the server when its charts cannot be created", async ({ page, owner, guard }) => {
  const project = await createDashboard(owner, unique("board"));
  await call(owner.token, "POST", `/team/${owner.teamId}/connections`, {
    name: unique("stripe"), type: "api", subType: "stripe", host: "https://api.stripe.com/v1",
  });
  guard.allow("POST", /chart-templates\/stripe\/core-revenue\/create$/, 400);
  // The refusal is played, so that nothing is created and no outside service is asked
  await page.route(/chart-templates\/stripe\/core-revenue\/create$/, async (route) => {
    await wait(2000);
    await route.fulfill({ status: 400, headers: { "access-control-allow-origin": "*" }, json: { error: "Smoke refusal" } });
  });
  await page.goto(`/dashboard/${project.id}/chart`);
  await page.getByRole("button", { name: "Browse templates" }).click();
  await page.getByRole("button", { name: /Core revenue/i }).click();
  const create = page.getByRole("button", { name: "Create selected" });
  await create.click();
  await expect(page.getByText("Smoke refusal")).toBeVisible();
  await expect(create).toBeEnabled();
});

// Added before the project slice moved to rune files (C4), and first run on the Redux slice
test("dashboard filters are saved for everyone, ordered, shown on the report and removed, and a failure puts the order back", async ({ page, owner, guard }) => {
  const project = await createDashboardWithChart(owner, unique("board"), unique("chart"));
  const stored = () => call(owner.token, "GET", `/project/${project.id}/dashboard-filters`);
  for (const value of ["alpha", "beta"]) {
    const id = randomUUID();
    await call(owner.token, "POST", `/project/${project.id}/dashboard-filter`, {
      id, onReport: false, configuration: { id, type: "variable", variable: value, dataType: "text", value },
    });
  }
  const filters = page.locator(".min-w-min");
  const values = () => filters.locator("input").evaluateAll((inputs) => inputs.map((input) => input.value));
  const choose = async (value, item) => {
    // The menu before it has closed
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    const index = (await values()).indexOf(value);
    await filters.locator("> div").nth(index).locator(".cursor-pointer").last().click();
    await page.getByRole("menuitem", { name: item }).click();
  };

  await page.goto(`/dashboard/${project.id}`);
  await expect.poll(values).toEqual(["alpha", "beta"]);
  const ordered = page.waitForResponse((item) => item.url().endsWith("/dashboard-filters/order"));
  await choose("alpha", "Move later");
  expect((await ordered).status()).toBe(200);
  await expect.poll(values).toEqual(["beta", "alpha"]);
  await page.reload();
  await expect.poll(values).toEqual(["beta", "alpha"]);

  guard.allow("PUT", /\/dashboard-filters\/order$/, 500);
  await page.route(/\/dashboard-filters\/order$/, (route) => route.fulfill({
    status: 500, headers: { "access-control-allow-origin": "*" }, body: "no",
  }));
  await choose("beta", "Move later");
  await expect(page.getByText("Failed to update the filter order. Please try again.")).toBeVisible();
  await expect.poll(values).toEqual(["beta", "alpha"]);

  await choose("beta", "Show on report");
  await expect(page.getByText("Filter updated successfully.")).toBeVisible();
  // The menu follows what was saved
  await filters.locator("> div").first().locator(".cursor-pointer").last().click();
  await expect(page.getByRole("menuitem", { name: "Hide from report" })).toBeVisible();
  await page.keyboard.press("Escape");
  expect((await stored()).map((item) => [item.configuration.value, item.onReport])).toEqual([["beta", true], ["alpha", false]]);

  await choose("alpha", "Remove from everyone");
  await expect(page.getByText("Filter removed from everyone successfully.")).toBeVisible();
  await expect.poll(values).toEqual(["beta"]);
  expect((await stored()).length).toBe(1);

  // A filter that only this browser has
  await page.evaluate(({ id, filter }) => {
    const filters = JSON.parse(localStorage.getItem("_cb_filters") || "{}");
    localStorage.setItem("_cb_filters", JSON.stringify({ ...filters, [id]: [...(filters[id] || []), filter] }));
  }, { id: project.id, filter: { id: randomUUID(), type: "variable", variable: "gamma", dataType: "text", value: "gamma" } });
  await page.reload();
  await expect.poll(values).toEqual(["beta", "gamma"]);
  await choose("gamma", "Save for everyone");
  await expect(page.getByText("Filter saved for everyone successfully.")).toBeVisible();
  expect((await stored()).map((item) => item.configuration.value)).toEqual(["beta", "gamma"]);
});

test("a share link can be changed and deleted, and a password is asked of visitors", async ({ page, browser, baseURL, owner, guard }) => {
  const name = unique("report");
  const chartName = unique("shown");
  const project = await createDashboardWithChart(owner, name, chartName);
  const { brewName } = await call(owner.token, "GET", `/project/${project.id}`);
  const policies = () => call(owner.token, "GET", `/project/${project.id}/share/policy`);

  await page.goto(`/report/${brewName}/edit`);
  await page.getByRole("complementary", { name: "Report editor" }).getByRole("button", { name: "Share", exact: true }).click();
  const drawer = page.getByRole("dialog").filter({ hasText: "Sharing settings" });
  await drawer.getByRole("button", { name: "New Link" }).click();
  await drawer.getByRole("button", { name: "Add parameter" }).click();
  await drawer.getByPlaceholder("Parameter name").fill("region");
  await drawer.getByPlaceholder("Parameter value").fill("east");
  await drawer.getByRole("button", { name: "Save & Regenerate links" }).click();
  await expect(page.getByText("Share link updated!")).toBeVisible();
  expect((await policies())[0].params).toEqual([{ key: "region", value: "east" }]);
  await drawer.getByText("Back to all links").click();
  await drawer.getByRole("button", { name: "Delete Link 1" }).click();
  await expect(page.getByText("Share link deleted!")).toBeVisible();
  await expect(drawer.getByText("No share links created yet")).toBeVisible();
  expect(await policies()).toEqual([]);

  for (const setting of ["Allow sharing", "Require password to view"]) {
    const toggle = drawer.getByRole("switch", { name: setting });
    await toggle.press("Space");
    await expect(toggle).toBeChecked();
  }
  await drawer.getByPlaceholder("Enter a password").fill("smoke-secret");
  await drawer.getByRole("button", { name: "Save password" }).click();
  await expect(drawer.getByText("Password is set")).toBeVisible();

  const visitorContext = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  guard.watch(visitorContext);
  guard.allow("GET", /^\/project\/\d+$/, 401);
  guard.allow("GET", new RegExp(`^/project/(dashboard/${brewName}|${brewName}/report)$`), 403);
  // The server takes five passwords in 15 minutes for each of the two pages, so each gets one
  const enter = async (visitor, password) => {
    await visitor.getByPlaceholder("Enter the password here").fill(password);
    await visitor.getByRole("button", { name: "Access report" }).click();
  };
  try {
    const dashboard = await visitorContext.newPage();
    await dashboard.goto(`/b/${brewName}`);
    await enter(dashboard, "wrong");
    await expect(dashboard.getByText("The password you entered is incorrect.")).toBeVisible();
    await expect(dashboard.getByPlaceholder("Enter the password here")).toBeVisible();
    await dashboard.evaluate(() => localStorage.removeItem("reportPassword"));

    // Until the new link has its token, the drawer opens the one of the deleted link
    const made = page.waitForResponse((item) => item.url().endsWith("/share/token") && item.request().method() === "POST");
    await drawer.getByRole("button", { name: "New Link" }).click();
    const { token } = await (await made).json();
    await expect(drawer.locator(`input[value*="${token}"]`)).toBeVisible();
    const popup = page.waitForEvent("popup");
    await drawer.getByRole("button", { name: "Open direct link in new tab" }).click();
    const shared = await popup;
    await shared.waitForURL(/[?&]token=.+/);
    const report = await visitorContext.newPage();
    await report.goto(shared.url());
    await enter(report, "smoke-secret");
    await expect(report.getByRole("heading", { name, exact: true })).toBeVisible();
    await expectChart(report, chartName);
  } finally {
    await visitorContext.close();
  }
});

test("a layout is saved, a refused layout says why, and a report keeps its changes", async ({ page, owner, guard }) => {
  const project = await createDashboardWithChart(owner, unique("board"), unique("chart"));
  await page.goto(`/dashboard/${project.id}`);
  const edit = async () => {
    await page.getByRole("button", { name: "Dashboard actions" }).click();
    await page.getByRole("menuitem", { name: "Edit layout" }).click();
  };
  const save = page.getByRole("button", { name: "Save changes" }).first();
  await edit();
  const saved = page.waitForResponse((item) => item.url().endsWith("/layout") && item.request().method() === "PUT");
  await save.click();
  expect((await saved).status()).toBe(200);
  await expect(save).toBeHidden();

  guard.allow("PUT", /\/layout$/, 409);
  await page.route(/\/project\/\d+\/layout$/, (route) => route.fulfill({
    status: 409, headers: { "access-control-allow-origin": "*" }, json: { message: "Smoke conflict" },
  }));
  await edit();
  await save.click();
  await expect(page.getByRole("alert").getByText("Smoke conflict")).toBeVisible();
  await page.getByRole("button", { name: "Discard edits and reload" }).click();
  await expect(page.getByText("Smoke conflict")).toBeHidden();

  const { brewName } = await call(owner.token, "GET", `/project/${project.id}`);
  const title = unique("title");
  await page.goto(`/report/${brewName}/edit`);
  await page.getByLabel("Report title").fill(title);
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await expect(page.getByText("Report saved")).toBeVisible();
  await page.goto(`/report/${brewName}`);
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
});

test("a failed load of the dashboards can be tried again, and a quick change of dashboard shows the last one", async ({ page, owner, guard }) => {
  const lists = /\/project\/team\/\d+$/;
  guard.allow("GET", lists, 500);
  await page.route(lists, (route) => route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, body: "no" }));
  await page.goto("/dashboards");
  const retry = page.getByRole("button", { name: "Retry loading dashboards" });
  await expect(retry).toBeVisible();
  await page.unroute(lists);
  await retry.click();
  await expect(options(page, "Sales dashboard")).toBeVisible();
  await expect(retry).toBeHidden();

  const projects = await call(owner.token, "GET", `/project/team/${owner.teamId}`);
  const slow = projects.find((item) => item.name === "Sales dashboard");
  const quick = projects.find((item) => item.name === "Empty dashboard");
  await page.route(new RegExp(`/project/${slow.id}\\?`), async (route) => {
    await wait(3000);
    await route.continue().catch(() => {});
  });
  await card(page, slow.name).getByRole("link", { name: slow.name }).click();
  await expect(page).toHaveURL(new RegExp(`/dashboard/${slow.id}`));
  await page.getByRole("link", { name: "Dashboards", exact: true }).click();
  await card(page, quick.name).getByRole("link", { name: quick.name }).click();
  await wait(4000);
  await expect(page.getByRole("heading", { name: /What would you like to chart|Create your first chart|Connect your data/ }))
    .toBeVisible();
  await expect(page.getByText("Region bars", { exact: true })).toHaveCount(0);
});

// Added with the dataset slice (C4), first run on the Redux slice
const datasetsPath = ({ teamId }) => `/team/${teamId}/datasets`;
const editor = (page) => page.getByRole("region", { name: "Query editor" });
const results = (page) => page.getByRole("region", { name: "Query results" });

async function writeQuery(page, query) {
  await editor(page).locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+A");
  await page.keyboard.insertText(query);
}

test("a dataset is created, its request runs with a variable, and a failed query or save says so", async ({ page, owner, guard }) => {
  const name = unique("dataset");
  const created = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith(datasetsPath(owner))) created.push(request);
  });
  // The answer for a dataset that has no request yet
  guard.allow("GET", /\/datasets\/\d+\/dataRequests$/, 404);
  let id;
  try {
    await page.goto("/datasets");
    await page.getByRole("button", { name: "Create dataset" }).click();
    await expect(page).toHaveURL(/\/datasets\/\d+$/);
    id = Number(page.url().split("/").at(-1));
    const stored = () => call(owner.token, "GET", `${datasetsPath(owner)}/${id}`);

    await expect(page.getByText("Select a connection")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save dataset" })).toBeDisabled();
    await page.getByPlaceholder("Search connections").fill("Own database");
    await page.getByRole("button", { name: "Select", exact: true }).click();
    // The first request becomes the main one
    await expect(page.getByRole("tab", { name: /Own database.*main/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save dataset" })).toBeEnabled();

    await writeQuery(page, "SELECT region, amount FROM mig_sales WHERE region = {{place}}");
    const variable = editor(page).locator(".cb-monaco-variable").first();
    const settings = page.getByRole("dialog").filter({ hasText: "Variable settings" });
    await variable.click();
    await settings.getByLabel("Default value").fill("east");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Variable saved successfully")).toBeVisible();
    await expect(settings).toBeHidden();

    const table = results(page).getByRole("grid", { name: "Results table" });
    await page.getByRole("button", { name: "Run query" }).click();
    await expect(table.getByText("east", { exact: true }).first()).toBeVisible();
    await expect(table.getByText("west", { exact: true })).toHaveCount(0);

    // The saved variable is changed, not added again
    await variable.click();
    await expect(settings.getByLabel("Default value")).toHaveValue("east");
    await settings.getByLabel("Default value").fill("west");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(settings).toBeHidden();
    await page.getByRole("button", { name: "Run query" }).click();
    await expect(table.getByText("west", { exact: true }).first()).toBeVisible();
    await expect(table.getByText("east", { exact: true })).toHaveCount(0);
    await variable.click();
    await settings.getByRole("button", { name: "Remove" }).click();
    await expect(page.getByText("Variable deleted successfully")).toBeVisible();
    await variable.click();
    await expect(settings.getByRole("button", { name: "Remove" })).toHaveCount(0);
    await settings.getByRole("button", { name: "Close" }).last().click();

    // A query that fails shows the reason; the next one that works shows its rows again
    guard.allow("POST", /\/dataRequests\/\d+\/request$/, 400);
    await writeQuery(page, "SELECT missing_column FROM mig_sales");
    await page.getByRole("button", { name: "Run query" }).click();
    await expect(results(page).getByText(/missing_column/).first()).toBeVisible();
    await writeQuery(page, "SELECT region, amount FROM mig_sales WHERE region = 'east'");
    await page.getByRole("button", { name: "Run query" }).click();
    await results(page).getByRole("tab", { name: "Table" }).click();
    await expect(table.getByText("east", { exact: true }).first()).toBeVisible();

    await writeQuery(page, "SELECT region, amount FROM mig_sales WHERE region = 'west'");
    await page.getByRole("button", { name: "Save request" }).click();
    await expect.poll(async () => (await stored()).DataRequests[0].query).toContain("'west'");

    // A dataset that cannot be saved stays a draft, with the form open. (The Redux slice ended the page here: it
    // gave the page a copy of the error that is not an `Error`, and the page showed that object in a message.)
    const save = page.getByRole("dialog").filter({ hasText: "Assign dashboard tags" });
    const one = new RegExp(`${datasetsPath(owner)}/${id}$`);
    guard.allow("PUT", one, 500);
    await page.route(one, (route) => (route.request().method() === "PUT"
      ? route.fulfill({ status: 500, body: "no" }) : route.fallback()));
    await page.getByRole("button", { name: "Save dataset" }).click();
    await save.getByLabel("Dataset name").fill(name);
    await save.getByRole("button", { name: "Save dataset" }).click();
    await expect(page.getByText("Could not save the dataset. Please try again.")).toBeVisible();
    await expect(save).toBeVisible();
    expect((await stored()).draft).toBe(true);
    await page.unroute(one);
    await save.getByRole("button", { name: "Save dataset" }).click();
    await expect(page.getByRole("heading", { name: "Create a chart from this dataset" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(save).toBeHidden();
    await expect(page.getByRole("link", { name }).first()).toBeVisible();
    expect(await stored()).toMatchObject({ name, draft: false, main_dr_id: (await stored()).DataRequests[0].id });
    expect(created).toHaveLength(1);

    await page.getByRole("button", { name: "Request actions" }).click();
    await page.getByRole("menuitem", { name: "Delete request" }).click();
    await expect(page.getByText("Select a connection")).toBeVisible();
    await expect.poll(async () => (await stored()).DataRequests).toEqual([]);
    await goTo(page, "Datasets");
    await expect(page.getByRole("grid", { name: "Dataset list" }).getByText(name)).toBeVisible();
  } finally {
    // It has the name of the app until it is saved, so the sweep does not find it
    if (id) {
      const { DataRequests: requests } = await call(owner.token, "GET", `${datasetsPath(owner)}/${id}`);
      for (const request of requests) await call(owner.token, "DELETE", `${datasetsPath(owner)}/${id}/dataRequests/${request.id}`);
      await call(owner.token, "DELETE", `${datasetsPath(owner)}/${id}`);
    }
  }
});

test("two data requests are joined and compiled, and the join is still there after a reload", async ({ page, owner }) => {
  const dataset = await createDataset(owner, unique("joined"));
  await page.goto(`/datasets/${dataset.id}`);
  await page.getByRole("button", { name: "Add data request" }).click();
  await page.getByPlaceholder("Search connections").fill("Own database");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await expect(page.getByRole("tab", { name: /needs config/ })).toBeVisible();
  await writeQuery(page, "SELECT region, count(*)::int AS orders FROM mig_sales GROUP BY region ORDER BY region");
  await page.getByRole("button", { name: "Run query" }).click();
  await expect(results(page).getByRole("grid", { name: "Results table" }).getByText("orders")).toBeVisible();

  await page.getByRole("tab", { name: "Join settings" }).click();
  await page.getByRole("button", { name: "Join with another source" }).click();
  await page.getByRole("button", { name: /Select a source/ }).last().click();
  await page.getByRole("option").nth(1).click();
  await expect(page.getByRole("option")).toHaveCount(0);
  // The fields come from the answers of the two requests
  for (const [index, field] of [[0, "region"], [1, "region"]]) {
    await expect(async () => {
      await page.getByRole("button", { name: /Select a field/ }).nth(index).click();
      await page.getByRole("option", { name: field, exact: true }).click({ timeout: 2000 });
    }).toPass();
    await expect(page.getByRole("option")).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Compile dataset data" }).click();
  await expect(page.locator(".Dataset-result-tut").getByText(/orders/).first()).toBeVisible();
  await expect(page.locator(".Dataset-result-tut").getByText(/total/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Saved", exact: true })).toBeDisabled();

  await page.reload();
  await expect(page.getByRole("tab", { name: /Join settings.*1 join/ })).toBeVisible();
  await expect(page.getByRole("tab", { name: /joined/ })).toBeVisible();
});

test("datasets are duplicated, tagged and deleted from the list, and a failure says so", async ({ page, owner, guard }) => {
  const project = await createDashboardWithChart(owner, unique("board"), unique("chart"));
  const all = () => call(owner.token, "GET", datasetsPath(owner));
  const mine = async () => (await all()).filter((item) => item.name.startsWith(PREFIX));
  const [{ name }] = await mine();
  const extra = unique("extra");
  await createDataset(owner, extra);
  const list = page.getByRole("grid", { name: "Dataset list" });
  const rows = (text) => list.getByRole("row").filter({ hasText: text });
  const choose = async (text, option) => {
    await rows(text).first().getByRole("button").last().click();
    await page.getByRole("menuitem", { name: option }).click();
  };
  const dialog = page.getByRole("dialog");

  await page.goto("/datasets");
  await expect(rows(extra)).toHaveCount(1);
  const copies = /\/datasets\/\d+\/duplicate$/;
  guard.allow("POST", copies, 500);
  await page.route(copies, (route) => route.fulfill({ status: 500, body: "no" }));
  await choose(extra, "Duplicate dataset");
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByText("Failed to duplicate dataset")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(rows(extra)).toHaveCount(1);
  await page.unroute(copies);
  await choose(extra, "Duplicate dataset");
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.getByText("Dataset duplicated successfully")).toBeVisible();
  await expect(rows(extra)).toHaveCount(2);

  await choose(name, "Edit tags");
  await dialog.getByText(project.name, { exact: true }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(rows(name).getByText(project.name)).toHaveCount(0);

  // The one with a chart says so before it goes
  await choose(name, "Delete");
  await expect(dialog.getByText("Related charts:")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await choose(extra, "Delete");
  await expect(dialog.getByText("No related charts found")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(rows(extra)).toHaveCount(1);

  // One of the two cannot be deleted: the selection stays, and the second try removes it
  const one = new RegExp(`${datasetsPath(owner)}/\\d+$`);
  guard.allow("DELETE", one, 500);
  await page.route(one, (route) => (route.request().method() === "DELETE"
    ? route.fulfill({ status: 500, body: "no" }) : route.fallback()));
  await page.getByRole("button", { name: "Select datasets" }).click();
  await rows(extra).getByRole("checkbox").click({ force: true });
  await page.getByRole("button", { name: "Delete selected" }).click();
  await dialog.getByRole("button", { name: "Delete selected" }).click();
  await expect(page.getByText("Failed to delete some of the datasets")).toBeVisible();
  await page.unroute(one);
  await dialog.getByRole("button", { name: "Delete selected" }).click();
  await expect(page.getByText("Datasets deleted successfully")).toBeVisible();
  await expect(rows(extra)).toHaveCount(0);
  expect((await mine()).map((item) => item.name)).toEqual([name]);
});

const REFUSED = { status: 500, headers: { "access-control-allow-origin": "*" }, json: { message: "Smoke refusal" } };
const refuse = (method) => (route) => (route.request().method() === method ? route.fulfill(REFUSED) : route.fallback());
const chartsOf = ({ token }, project) => call(token, "GET", `/project/${project.id}/chart`);
const CHART_RUN = /\/project\/\d+\/chart\/\d+\/query(\?.*)?$/;

test("a chart is created from a dataset and edited, and a refusal says so", async ({ page, owner, guard }) => {
  const project = await createDashboard(owner, unique("board"));
  const name = unique("data");
  await createDataset(owner, name, [project.id]);
  const drawn = page.getByRole("img", { name: /The data is as follows: the data for \S+ is / });

  await page.goto(`/dashboard/${project.id}/chart`);
  await page.getByRole("button", { name: "Start from a dataset" }).click();
  const create = page.getByRole("button", { name: `Create chart from ${name}` });
  const list = /\/project\/\d+\/chart$/;
  guard.allow("POST", list, 500);
  await page.route(list, refuse("POST"));
  await create.click();
  await expect(page.getByText("Can't create the chart")).toBeVisible();
  expect(await chartsOf(owner, project)).toEqual([]);
  await page.unroute(list);
  await create.click();
  await expect(page).toHaveURL(/\/chart\/\d+\/edit(\?.*)?$/);
  await expect(drawn).toBeVisible();
  const [{ id }] = await chartsOf(owner, project);
  const stored = async () => (await chartsOf(owner, project))[0];

  await page.getByRole("tab", { name: "Appearance" }).click();
  const legend = page.getByRole("checkbox", { name: "Legend" });
  const labels = page.getByRole("checkbox", { name: "Data labels" });
  const settings = async () => {
    const { legend: shown, dataLabels } = (await stored()).visualization.settings;
    return [shown?.visible, dataLabels];
  };
  // Quick changes are saved one after the other
  await legend.press("Space");
  await labels.press("Space");
  await expect.poll(settings).toEqual([true, true]);
  await expect(page.getByRole("button", { name: "Chart saved" })).toBeVisible();

  const one = new RegExp(`/project/${project.id}/chart/${id}(\\?.*)?$`);
  guard.allow("PUT", one, 500);
  await page.route(one, refuse("PUT"));
  await legend.press("Space");
  await expect(page.getByRole("alert").getByText("Smoke refusal")).toBeVisible();
  await page.unroute(one);
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Reload latest" }).click();
  await expect(page.getByText("Smoke refusal")).toHaveCount(0);
  await expect(legend).toBeChecked();

  // A second dataset, its label, and removing it again
  await page.getByRole("tab", { name: "Data", exact: true }).last().click();
  await page.getByRole("button", { name: "Add dataset" }).click();
  await page.getByRole("button", { name: new RegExp(`^${name}.*Created`) }).click();
  await expect.poll(async () => (await stored()).ChartDatasetConfigs.length).toBe(2);
  const label = page.getByRole("textbox", { name: "Dataset label" });
  await label.fill("Second label");
  // The server refuses the run that follows the label
  guard.allow("POST", CHART_RUN, 400);
  const ran = page.waitForResponse((item) => item.url().includes("skip_parsing=true"));
  await label.press("Enter");
  await ran;
  await expect.poll(async () => (await stored()).ChartDatasetConfigs.map((item) => item.legend)).toContain("Second label");
  await page.getByRole("button", { name: "Remove dataset: Second label" }).click();
  await expect.poll(async () => (await stored()).ChartDatasetConfigs.length).toBe(1);

  guard.allow("POST", CHART_RUN, 500);
  await page.route(CHART_RUN, refuse("POST"));
  await page.getByRole("button", { name: "Refresh chart" }).click();
  await expect(page.getByRole("button", { name: "Refresh chart" })).toBeEnabled();
  await expect(drawn).toBeVisible();
  await page.unroute(CHART_RUN);
  await page.reload();
  await expect(drawn).toBeVisible();
});

test("a chart is refreshed, put on the report and deleted from its menu, and a failed run says so", async ({ page, owner, guard }) => {
  const name = unique("chart");
  const project = await createDashboardWithChart(owner, unique("board"), name);
  const stored = async () => (await chartsOf(owner, project))[0];
  const choose = async (item) => {
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await page.locator(".chart-settings-tutorial").click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await page.goto(`/dashboard/${project.id}`);
  await expectChart(page, name);

  const run = /\/project\/\d+\/chart\/\d+\/(query|filter)(\?.*)?$/;
  guard.allow("POST", /\/project\/\d+\/chart\/\d+\/(query|filter)$/, 500);
  await page.route(run, refuse("POST"));
  await choose("Refresh chart");
  await expect(page.getByRole("alert").getByText("Could not load this chart.")).toBeVisible();
  await page.unroute(run);
  await page.getByRole("button", { name: "Try again" }).click();
  await expectChart(page, name);
  const again = page.waitForResponse((item) => run.test(item.url()) && item.request().method() === "POST");
  await choose("Refresh chart");
  expect((await again).status()).toBe(200);
  await expectChart(page, name);

  const download = page.waitForEvent("download");
  await choose("Export to Excel");
  expect((await download).suggestedFilename()).toMatch(/\.xlsx$/);

  await choose("Remove from report");
  await expect.poll(async () => (await stored()).onReport).toBe(false);
  await choose("Add to report");
  await expect.poll(async () => (await stored()).onReport).toBe(true);

  const one = /\/project\/\d+\/chart\/\d+$/;
  guard.allow("DELETE", one, 500);
  await page.route(one, refuse("DELETE"));
  await choose("Delete chart");
  await page.getByRole("button", { name: "Remove completely" }).click();
  await wait(1000);
  await page.unroute(one);
  expect((await chartsOf(owner, project)).length).toBe(1);
  await page.reload();
  await expectChart(page, name);
  await choose("Delete chart");
  await page.getByRole("button", { name: "Remove completely" }).click();
  await expect(page.locator(".card").filter({ has: page.getByText(name, { exact: true }) })).toHaveCount(0);
  await expect.poll(async () => (await chartsOf(owner, project)).length).toBe(0);
});

test("a text widget is added, cancelled, saved, edited and deleted, and a chart is dragged", async ({ page, owner }) => {
  const name = unique("chart");
  const project = await createDashboardWithChart(owner, unique("board"), name);
  const widget = page.locator("[data-chart-id]").filter({ hasNotText: name });
  const add = async (text) => {
    await page.getByRole("button", { name: "More items" }).click();
    await page.getByRole("menuitem", { name: "Add text" }).click();
    await page.getByRole("textbox", { name: "Markdown content" }).fill(text);
  };
  const save = page.getByRole("button", { name: "Save changes" }).first();
  const choose = async (item) => {
    await widget.getByRole("button").last().click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  await page.goto(`/dashboard/${project.id}`);
  await expectChart(page, name);
  await add("First words");
  await page.getByRole("button", { name: "Cancel" }).first().click();
  await expect(widget).toHaveCount(0);
  await add("Second words");
  await save.click();
  await expect(save).toBeHidden();
  await expect(widget.getByText("Second words")).toBeVisible();
  const text = async () => (await chartsOf(owner, project)).filter((chart) => chart.type === "markdown").map((chart) => chart.content);
  await expect.poll(text).toEqual(["Second words"]);

  await choose("Edit content");
  await page.getByRole("textbox", { name: "Markdown content" }).fill("Third words");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(widget.getByText("Third words")).toBeVisible();
  await expect.poll(text).toEqual(["Third words"]);
  await choose("Delete widget");
  await page.getByRole("button", { name: "Remove completely" }).click();
  await expect(widget).toHaveCount(0);
  await expect.poll(text).toEqual([]);

  const layout = async () => (await chartsOf(owner, project))[0].layout;
  const before = await layout();
  await page.getByRole("button", { name: "Dashboard actions" }).click();
  await page.getByRole("menuitem", { name: "Edit layout" }).click();
  await expect(save).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const box = await page.locator("[data-chart-id]").boundingBox();
  await page.mouse.move(box.x + 60, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + box.height / 2, { steps: 5 });
  await page.mouse.move(box.x + 460, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await save.click();
  await expect(save).toBeHidden();
  await expect.poll(layout).not.toEqual(before);
  await expectChart(page, name);
});

test("a filter on a chart changes what it shows, and only the last one counts", async ({ page, owner }) => {
  const name = unique("chart");
  const project = await createDashboardWithChart(owner, unique("board"), name);
  const [{ ChartDatasetConfigs: [{ dataset_id: dataset }] }] = await chartsOf(owner, project);
  await call(owner.token, "PUT", `/team/${owner.teamId}/datasets/${dataset}`, {
    conditions: [{
      id: randomUUID(), field: "root[].region", operator: "is", value: "", type: "string",
      exposed: true, hideValues: true, displayName: "Region",
    }],
  });
  const run = /\/project\/\d+\/chart\/(batch|\d+\/filter)(\?.*)?$/;
  const field = page.locator("[data-chart-id]").getByRole("textbox").first();
  await page.goto(`/dashboard/${project.id}`);
  await expectChart(page, name);
  const shows = (region) => expect(page.getByRole("img", {
    name: new RegExp(`The data is as follows: the data for ${region} is [\\d, ]+\\.?$`),
  })).toBeVisible();
  const filter = async (region) => {
    const asked = page.waitForRequest((item) => run.test(item.url()) && item.postData()?.includes(region));
    await field.fill(region);
    await field.press("Enter");
    await asked;
  };

  // The first answer is the last to arrive
  await page.route(run, async (route) => {
    const slow = route.request().postData().includes("east");
    const response = await route.fetch();
    if (slow) await wait(3000);
    await route.fulfill({ response });
  });
  await filter("east");
  await filter("west");
  await shows("west");
  await wait(3500);
  await shows("west");
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a shared chart opens by its link and embedded, also with a password", async ({ page, browser, baseURL, owner, guard }) => {
  const name = unique("chart");
  const project = await createDashboardWithChart(owner, unique("board"), name);
  const [{ id }] = await chartsOf(owner, project);
  await call(owner.token, "PUT", `/project/${project.id}`, { public: true });
  await page.goto(`/dashboard/${project.id}`);
  await expectChart(page, name);
  await page.locator(".chart-settings-tutorial").click();
  await page.getByRole("menuitem", { name: "Share", exact: true }).click();
  const toggle = page.getByRole("switch", { name: "Public sharing" });
  await toggle.press("Space");
  await expect(toggle).toBeChecked();
  const direct = page.getByRole("textbox", { name: "Direct link" });
  await expect(direct).toHaveValue(/token=.+/);
  const link = await direct.inputValue();
  const links = page.getByRole("listbox", { name: "Share policies" }).getByRole("option");
  await page.getByRole("dialog").getByRole("button", { name: "New", exact: true }).click();
  await expect(page.getByText("New share link created!")).toBeVisible();
  await expect(links).toHaveCount(2);
  await links.last().getByRole("button").click();
  await expect(page.getByText("Share link deleted!")).toBeVisible();
  await expect(links).toHaveCount(1);
  const [{ configurationVersion: expectedVersion }] = await chartsOf(owner, project);
  await call(owner.token, "PUT", `/project/${project.id}/chart/${id}`, { public: true, expectedVersion, operationId: randomUUID() });

  const visitorContext = await browser.newContext({ baseURL, storageState: SIGNED_OUT });
  guard.watch(visitorContext);
  const visitor = await visitorContext.newPage();
  const drawn = visitor.getByRole("img", { name: /The data is as follows: the data for east is / });
  const embedded = link.replace(/\/chart\/.*\/share/, `/chart/${id}/embedded`);
  try {
    await visitor.goto(link);
    await expect(drawn).toBeVisible();
    await visitor.goto(embedded);
    await expect(drawn).toBeVisible();
    await call(owner.token, "PUT", `/project/${project.id}`, { passwordProtected: true, password: "smoke-secret" });
    guard.allow("GET", /^\/chart\/(share\/.+|\d+\/embedded)$/, 403);
    guard.allow("GET", /^\/chart\/(share\/.+|\d+\/embedded)$/, 401);
    for (const [index, address] of [link, embedded].entries()) {
      await visitor.goto(address);
      const password = visitor.getByLabel("Dashboard password");
      if (index === 0) {
        await password.fill("wrong");
        await visitor.getByRole("button", { name: "View chart" }).click();
        await expect(visitor.getByText("Enter the correct password.")).toBeVisible();
      }
      await password.fill("smoke-secret");
      await visitor.getByRole("button", { name: "View chart" }).click();
      await expect(drawn).toBeVisible();
    }
  } finally {
    await visitorContext.close();
  }
});

test("a visitor refreshes the charts of a public dashboard", async ({ page, owner, guard }) => {
  const name = unique("report");
  const chartName = unique("chart");
  const project = await createDashboardWithChart(owner, name, chartName);
  const { brewName } = await call(owner.token, "GET", `/project/${project.id}`);
  const allow = (allowReportRefresh) => call(owner.token, "PUT", `/team/${owner.teamId}`, { allowReportRefresh });
  await allow(true);
  try {
    await page.goto(`/b/${brewName}`);
    await expectChart(page, chartName);
    const run = /\/chart\/\d+\/query$/;
    const ran = page.waitForResponse((item) => run.test(new URL(item.url()).pathname) && item.request().method() === "POST");
    await page.getByRole("button", { name: "Refresh charts" }).click();
    expect((await ran).status()).toBe(200);
    await expectChart(page, chartName);
    guard.allow("POST", run, 500);
    await page.route(run, refuse("POST"));
    await page.getByRole("button", { name: "Refresh charts" }).click();
    await expect(page.getByRole("button", { name: "Refresh charts" })).toBeEnabled();
    await expectChart(page, chartName);
  } finally {
    await allow(false);
  }
});

test("a chart is made from the page of a dataset, and a refusal says so", async ({ page, owner, guard }) => {
  const name = unique("board");
  const project = await createDashboard(owner, name);
  const { id } = await createDataset(owner, unique("data"), [project.id]);
  await page.goto(`/datasets/${id}`);
  await page.getByRole("button", { name: "Save & create chart" }).click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Create chart" });
  await expect(dialog.getByRole("group").getByText(name)).toBeVisible();
  const create = dialog.getByRole("button", { name: "Create chart" });
  const list = /\/project\/\d+\/chart$/;
  guard.allow("POST", list, 500);
  await page.route(list, refuse("POST"));
  await create.click();
  await expect(page.getByText("Could not create the chart. Please try again.")).toBeVisible();
  await page.unroute(list);
  await create.click();
  await expect(page).toHaveURL(/\/chart\/\d+\/edit(\?.*)?$/);
  await expect(page.getByRole("img", { name: /The data is as follows/ })).toBeVisible();
});
