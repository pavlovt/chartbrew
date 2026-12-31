// B3: writes that fail in the middle, answers out of order, offline and back, a 401 and a 429 for everything,
// and pages left while a write runs, on the port and on `master`.
//   node scripts/migration/attacks/b3/writes.mjs [port] [master] [part of a name]
// Each case gives what was seen, step by step; the two builds have to give the same.
import {
  api, API, browser, charts, FAULTS, go, open, project, projects, quiet, team, text, wait,
} from "./common.mjs";

const [PORT = "http://localhost:3200", MASTER = "http://localhost:3210", only = ""] = process.argv.slice(2);
const made = { projects: [], datasets: [] };
let number = 0;
const unique = (what) => { number += 1; return `b3 ${what} ${Date.now()}${number}`; };
const newDashboard = async (what) => {
  const one = await api("/project", { method: "POST", body: { name: unique(what), team_id: team.id } });
  made.projects.push(one.id);
  return one;
};
const database = (await api(`/team/${team.id}/connections`)).find((item) => item.name === "Own database");
const SALES = "SELECT region, sum(amount)::int AS total FROM mig_sales GROUP BY region ORDER BY region";
const newDataset = async (name, projectIds = [], query = SALES) => {
  const one = await api(`/team/${team.id}/datasets/quick-create`, {
    method: "POST",
    body: {
      name, draft: false, project_ids: projectIds, xAxis: "root[].region", yAxis: "root[].total", yAxisOperation: "sum",
      dataRequests: [{ connection_id: database.id, query }],
    },
  });
  made.datasets.push(one.id);
  return one;
};
const withChart = async (what) => {
  const board = await newDashboard(what);
  const dataset = await newDataset(unique("data"), [board.id]);
  const chart = await api(`/project/${board.id}/chart/quick-create`, {
    method: "POST", body: { name: unique("chart"), type: "bar", draft: false, onReport: true, chartDatasetConfigs: [{ dataset_id: dataset.id }] },
  });
  await api(`/project/${board.id}/chart/${chart.id}/query`, { method: "POST", body: {} });
  return board;
};

// What a step shows: the toasts and alerts of the page. Then they are waited out.
const said = async (page) => {
  // The API of the test sometimes takes 30 s for one write
  await page.locator("[role=status], [role=alert]").filter({ hasText: /\w/ }).first().waitFor({ timeout: 45000 }).catch(() => {});
  await wait(500);
  const all = await page.locator("[role=status], [role=alert]").allInnerTexts();
  // A toast stays while the mouse is over it, covers what is under it, and would be read again in the next step
  await page.mouse.move(2, 2);
  await wait(4500);
  return [...new Set(all.map((one) => one.replace(/\s+/g, " ").trim()).filter(Boolean))].join(" & ") || "nothing";
};
const shown = (locator) => locator.waitFor({ timeout: 45000 }).then(() => true, () => false);
// The next `times` calls of this kind meet the fault
const break_ = async (page, method, path, fault, times = 1) => {
  let left = times;
  await page.route(path, (route) => {
    if (route.request().method() !== method || left === 0) return route.fallback();
    left -= 1;
    return fault(route);
  });
};
const slow = (page, method, path, ms) => page.route(path, async (route) => {
  if (route.request().method() === method) await wait(ms(route.request()));
  await route.fallback().catch(() => {});
});
const options = (page, name) => page.getByRole("button", { name: `Open options for ${name}`, exact: true });
// The sidebar has a pin of its own
const card = (page, name) => page.getByRole("button").filter({ has: options(page, name) });
const pin = (page, name) => card(page, name).getByRole("button", { name: `Pin ${name}`, exact: true });
const unpin = (page, name) => card(page, name).getByRole("button", { name: `Unpin ${name}`, exact: true });

const perFault = {
  async rename({ page, app, fault, see }) {
    const board = await newDashboard("rename");
    const next = unique("renamed");
    await page.goto(`${app}/dashboard/${board.id}/settings`);
    const field = page.getByLabel("Dashboard name", { exact: true });
    await field.waitFor();
    await quiet(page);
    await break_(page, "PUT", /\/project\/\d+$/, fault);
    await field.fill(next);
    const save = page.getByRole("button", { name: "Save changes", exact: true });
    await save.click();
    see("refused", await said(page), await field.inputValue() === next ? "typed name kept" : "typed name lost");
    await save.click();
    see("again", await shown(page.getByText("Dashboard updated.").first()));
    await go(page, "/dashboards");
    see("in the list", await shown(options(page, next)), "old name", await options(page, board.name).count());
  },
  async pin({ page, app, fault, see }) {
    const { name } = await newDashboard("pin");
    await page.goto(`${app}/dashboards`);
    await pin(page, name).waitFor();
    await quiet(page);
    await break_(page, "POST", /\/pin$/, fault);
    await pin(page, name).click();
    see("refused", await said(page), "pinned", await unpin(page, name).count());
    await pin(page, name).click();
    see("again", await shown(unpin(page, name)));
    await quiet(page);
    await break_(page, "DELETE", /\/pin\/[\w-]+$/, fault);
    await unpin(page, name).click();
    see("unpin refused", await said(page), "pinned", await unpin(page, name).count());
    await unpin(page, name).click();
    see("unpin again", await shown(pin(page, name)));
  },
  async layout({ page, app, fault, see }) {
    const board = await withChart("layout");
    await page.goto(`${app}/dashboard/${board.id}`);
    await quiet(page);
    await page.getByRole("button", { name: "Dashboard actions" }).click();
    await page.getByRole("menuitem", { name: "Edit layout" }).click();
    const save = page.getByRole("button", { name: "Save changes" }).first();
    await save.waitFor();
    const box = () => page.locator(".react-grid-item").first().evaluate((item) => `${item.style.transform} ${item.style.width}`);
    const start = await box();
    const { x, y } = await page.locator(".react-grid-item").first().boundingBox();
    await page.mouse.move(x + 60, y + 20);
    await page.mouse.down();
    await page.mouse.move(x + 260, y + 40, { steps: 6 });
    await page.mouse.move(x + 460, y + 40, { steps: 6 });
    await page.mouse.up();
    await wait(500);
    const moved = await box();
    see("dragged", moved !== start);
    await break_(page, "PUT", /\/layout$/, fault);
    await save.click();
    see("refused", await said(page), "still editing", await save.isVisible(), "drag kept", await box() === moved);
    await save.click().catch(() => {});
    see("again", await save.waitFor({ state: "hidden", timeout: 45000 }).then(() => "saved", () => "not saved"));
    const [chart] = await api(`/project/${board.id}/chart`);
    see("on the server", JSON.stringify(chart.layout?.lg));
  },
  async filters({ page, app, fault, see }) {
    const board = await withChart("filters");
    for (const value of ["alpha", "beta"]) {
      const id = crypto.randomUUID();
      await api(`/project/${board.id}/dashboard-filter`, {
        method: "POST", body: { id, onReport: false, configuration: { id, type: "variable", variable: value, dataType: "text", value } },
      });
    }
    await page.goto(`${app}/dashboard/${board.id}`);
    await quiet(page);
    const values = () => page.locator(".min-w-min input").evaluateAll((inputs) => inputs.map((input) => input.value).join());
    const choose = async (item) => {
      await page.locator(".min-w-min > div").first().locator(".cursor-pointer").last().click();
      await page.getByRole("menuitem", { name: item }).click();
    };
    see("before", await values());
    await break_(page, "PUT", /\/dashboard-filters\/order$/, fault);
    await choose("Move later");
    see("order refused", await said(page), await values());
    await quiet(page);
    await choose("Move later");
    await quiet(page);
    see("order again", await values());
    for (const filter of await api(`/project/${board.id}/dashboard-filters`)) {
      await api(`/project/${board.id}/dashboard-filter/${filter.id}`, { method: "DELETE" });
    }
  },
  async variable({ page, app, fault, see }) {
    const { id } = await newDataset(unique("variable"), [], "SELECT region, amount AS total FROM mig_sales WHERE region = {{place}}");
    await page.goto(`${app}/datasets/${id}`);
    await quiet(page);
    const variable = page.getByRole("region", { name: "Query editor" }).locator(".cb-monaco-variable").filter({ hasText: "place" }).first();
    const settings = page.getByRole("dialog").filter({ hasText: "Variable settings" });
    const value = settings.getByLabel("Default value");
    const save = settings.getByRole("button", { name: "Save", exact: true });
    await variable.click();
    await value.fill("east");
    await break_(page, "POST", /\/variableBindings$/, fault);
    await save.click();
    see("refused", await said(page), "open", await settings.count(), await value.inputValue().catch(() => ""));
    if (!await settings.count()) { await variable.click(); await value.fill("east"); }
    await save.click();
    see("again", await said(page), "open", await settings.count());
    if (await settings.count()) return;
    await variable.click();
    see("kept", await value.inputValue());
    await break_(page, "DELETE", /\/variableBindings\/[\w-]+$/, fault);
    await settings.getByRole("button", { name: "Remove" }).click();
    see("remove refused", await said(page), "open", await settings.count());
    if (!await settings.count()) await variable.click();
    see("still there", await value.inputValue(), await settings.getByRole("button", { name: "Remove" }).count());
  },
  async "bulk delete"({ page, app, fault, see }) {
    const group = unique("bulk");
    for (const one of ["one", "two", "three"]) await newDataset(`${group} ${one}`);
    await page.goto(`${app}/datasets`);
    const list = page.getByRole("grid", { name: "Dataset list" });
    await page.getByPlaceholder("Search datasets").fill(group);
    await page.getByRole("button", { name: "Select datasets" }).click();
    for (const one of ["one", "two", "three"]) await list.getByText(`${group} ${one}`, { exact: true }).click();
    const left = async () => (await list.innerText()).split(group).slice(1).map((one) => one.trim().split(/\s/)[0]).sort().join();
    // The second of three
    let calls = 0;
    await page.route(/\/datasets\/\d+$/, (route) => {
      if (route.request().method() !== "DELETE") return route.fallback();
      calls += 1;
      return calls === 2 ? fault(route) : route.fallback();
    });
    await page.getByRole("button", { name: "Delete selected" }).click();
    const sure = page.getByRole("dialog").getByRole("button", { name: "Delete selected" });
    await sure.click();
    see("one refused", await said(page));
    await quiet(page);
    const stored = (await api(`/team/${team.id}/datasets`)).filter((one) => (one.name || one.legend || "").startsWith(group)).length;
    see("dialog open", await sure.count(), "rows left", await page.getByText(group).count(), "stored", stored);
    await page.reload();
    await page.getByPlaceholder("Search datasets").fill(group);
    await quiet(page);
    see("after a reload", (await left()).split(",").length);
  },
};

const PATHS = ["/", "/datasets", "/connections", "/dashboards", "/integrations", "/settings/members", `/dashboard/${project.id}`];
const everywhere = async (page, see, name) => {
  for (const path of PATHS) {
    await go(page, path);
    await quiet(page, 200);
    see(`${name} ${path}`, (await text(page)).slice(0, 4000));
  }
};
const whole = (fault) => async ({ page, app, see, errors }) => {
  await page.goto(`${app}/`);
  await quiet(page);
  let sent = 0;
  await page.route(`${API}/**`, (route) => {
    sent += 1;
    return fault(route);
  });
  await everywhere(page, see, "broken");
  see.note(`${sent} requests while broken`);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await everywhere(page, see, "back");
  see("thrown", errors.join(" & "));
};
const once = {
  "everything 401 in the middle of a page": whole(FAULTS["401"]),
  "everything 429": whole(FAULTS["429"]),
  "everything aborted": whole(FAULTS.aborted),
  async "offline and back"({ page, app, context, see, errors }) {
    await page.goto(`${app}/`);
    await quiet(page);
    for (const path of PATHS) { await go(page, path); await quiet(page, 100); }
    await context.setOffline(true);
    await everywhere(page, see, "offline");
    await context.setOffline(false);
    await wait(1500);
    see("back, nothing pressed", (await text(page)).slice(0, 3000));
    await everywhere(page, see, "back");
    see("thrown", errors.join(" & "));
  },
  // The first dashboard answers after the second one
  async "dashboards out of order"({ page, app, see }) {
    const other = projects.find((one) => one.name === "Empty dashboard");
    await page.goto(`${app}/dashboards`);
    await quiet(page);
    await slow(page, "GET", new RegExp(`/project/${project.id}(\\?|/|$)`), () => 2500);
    await slow(page, "POST", new RegExp(`/project/${project.id}/`), () => 2500);
    await go(page, `/dashboard/${project.id}`);
    await wait(400);
    await go(page, `/dashboard/${other.id}`);
    await wait(4000);
    await quiet(page);
    see("the last one", await text(page));
    await go(page, `/dashboard/${project.id}`);
    await wait(500);
    await go(page, `/dashboard/${other.id}`);
    await wait(500);
    await go(page, `/dashboard/${project.id}`);
    await wait(6000);
    await quiet(page);
    see("there and back", charts.filter((chart) => chart.name).length, await text(page));
  },
  // The answers of the lists come in a random order, and pages are changed meanwhile
  async "answers in any order"({ page, app, see, errors }) {
    let seed = 7;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    await slow(page, "GET", `${API}/**`, () => random() * 1500);
    await page.goto(`${app}/`);
    for (let i = 0; i < 24; i += 1) { await go(page, PATHS[(i * 3) % PATHS.length]); await wait(random() * 700); }
    await quiet(page, 1700);
    await everywhere(page, see, "then");
    see("thrown", errors.join(" & "));
  },
  // The page is left before the write has its answer
  async "left during a write"({ page, app, see, errors }) {
    const board = await newDashboard("left");
    const next = unique("left renamed");
    await page.goto(`${app}/dashboard/${board.id}/settings`);
    const field = page.getByLabel("Dashboard name", { exact: true });
    await field.waitFor();
    await quiet(page);
    await slow(page, "PUT", /\/project\/\d+$/, () => 1500);
    await field.fill(next);
    await page.getByRole("button", { name: "Save changes", exact: true }).click();
    await go(page, "/dashboards");
    await wait(2500);
    see("new name", await shown(options(page, next)), "old name", await options(page, board.name).count(), "thrown", errors.join());
  },
};

const clean = (one) => String(one).replace(/b3 (\w+ )?(\w+ )?\d+/g, "b3 …").replace(/\d+(\.\d+)? ?(ms|px)/g, "…");
const run = async (app, name, attack, fault) => {
  const { page, context, errors } = await open(app);
  page.setDefaultTimeout(45000);
  const seen = [];
  const notes = [];
  const see = (...what) => seen.push(clean(what.join(" ")));
  see.note = (one) => notes.push(one);
  try {
    await attack({ page, app, context, errors, fault, see });
  } catch (error) {
    seen.push(`stopped: ${error.message.split("\n")[0].slice(0, 160)}`);
  }
  if (fault && errors.length) seen.push(`thrown ${errors.join(" & ")}`);
  await context.close();
  return { seen, notes };
};
const cases = [
  ...Object.entries(perFault).flatMap(([name, attack]) => Object.entries(FAULTS)
    .filter(([fault]) => !["aborted", "no body"].includes(fault))
    .map(([fault, make]) => [`${name}, ${fault}`, attack, make])),
  ...Object.entries(once),
].filter(([name]) => name.includes(only));
for (const [name, attack, fault] of cases) {
  const [port, master] = [await run(PORT, name, attack, fault), await run(MASTER, name, attack, fault)];
  const differ = port.seen.map((one, i) => [one, master.seen[i]]).filter(([a, b]) => a !== b);
  console.log(`${name}: ${differ.length || port.seen.length !== master.seen.length ? "DIFFER" : "same"} in ${port.seen.length} steps ${port.notes} / ${master.notes}`);
  if (fault && !differ.length) console.log(`   ${port.seen.join(" | ").slice(0, 420)}`);
  // So that a page that never came does not pass for the same
  if (!fault) console.log(`   ${port.seen.map((one) => `${one.slice(0, 24)}: ${one.length} "${one.slice(-40)}"`).join("\n   ")}`);
  differ.forEach(([a = "", b = ""]) => {
    const at = Math.max(0, [...a].findIndex((c, i) => c !== b[i]) - 30);
    console.log(`   port   ${a.slice(0, 40)} … ${a.slice(at, at + 160)}\n   master ${b.slice(0, 40)} … ${b.slice(at, at + 160)}`);
  });
}
for (const id of made.projects) await api(`/project/${id}`, { method: "DELETE" });
for (const id of made.datasets) await api(`/team/${team.id}/datasets/${id}`, { method: "DELETE" });
await browser.close();
