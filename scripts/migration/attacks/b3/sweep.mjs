// B3: each page of the app, with one fault in one of its requests at a time, on the port and on `master`.
//   node scripts/migration/attacks/b3/sweep.mjs [port] [master] [part of a page] [part of a fault]
// It says where the two show or throw something else, during the fault and after it is over.
import {
  API, browser, charts, datasets, FAULTS, go, open, project, quiet, short, text,
} from "./common.mjs";

const [PORT = "http://localhost:3200", MASTER = "http://localhost:3210", onlyPage = "", onlyFault = ""] = process.argv.slice(2);
const PAGES = [
  "/", "/datasets", `/datasets/${datasets[0].id}`, "/connections", "/integrations", "/settings/members", "/settings/team",
  "/settings/profile", `/dashboard/${project.id}`, `/dashboard/${project.id}/chart/${charts[0].id}/edit`,
].filter((path) => path.includes(onlyPage));
const count = (asked) => Object.values(asked).reduce((sum, one) => sum + one, 0);

// The API is asked once for each request, and its answer is played again: eight pages at once are too much for it,
// and both builds then get the same answers.
const answers = new Map();
const play = async (route) => {
  const request = route.request();
  const key = `${request.method()} ${request.url()} ${request.postData() || ""}`;
  if (!answers.has(key)) {
    answers.set(key, route.fetch({ timeout: 60000 }).then(async (response) => ({
      status: response.status(), headers: response.headers(), body: await response.body(),
    })));
  }
  const answer = await answers.get(key);
  return route.fulfill({ ...answer, headers: { ...answer.headers, "access-control-allow-origin": "*" } });
};

async function visit(app, path, key, fault) {
  const { page, context, errors } = await open(app);
  const asked = {};
  let on = true;
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.continue();
    const name = `${request.method()} ${short(request.url())}`;
    asked[name] = (asked[name] || 0) + 1;
    return (on && name === key ? fault(route) : play(route)).catch(() => {});
  });
  await page.goto(`${app}${path}`);
  await quiet(page);
  const during = await text(page);
  const sent = count(asked);
  on = false;
  await go(page, path === "/datasets" ? "/connections" : "/datasets");
  await quiet(page, 300);
  await go(page, path);
  await quiet(page);
  const after = await text(page);
  await context.close();
  return { during, after, sent, asked, thrown: [...new Set(errors)] };
}
const differ = (a, b) => {
  const at = [...a].findIndex((c, i) => c !== b[i]);
  const from = Math.max(0, (at < 0 ? a.length : at) - 25);
  return `"${a.slice(from, from + 90)}" / "${b.slice(from, from + 90)}"`;
};

const jobs = [];
const pagesOf = {};
for (const path of PAGES) {
  const [port, master] = [await visit(PORT, path), await visit(MASTER, path)];
  const names = [...new Set([...Object.keys(port.asked), ...Object.keys(master.asked)])];
  console.log(`${path}: requests with a return ${count(port.asked)} / ${count(master.asked)}`);
  if (port.during !== master.during) console.log(`   without a fault ${differ(port.during, master.during)}`);
  if (port.after !== master.after) console.log(`   on the return ${differ(port.after, master.after)}`);
  const more = names.filter((name) => port.asked[name] !== master.asked[name]);
  if (more.length) console.log(`   ${more.map((name) => `${name} ${port.asked[name] || 0}/${master.asked[name] || 0}`).join(", ")}`);
  // A request that every page sends is tried on two of them
  names.filter((key) => { pagesOf[key] = (pagesOf[key] || 0) + 1; return pagesOf[key] < 3; }).forEach((key) => Object.keys(FAULTS).filter((name) => (onlyFault ? name.includes(onlyFault) : name !== "aborted"))
    .forEach((name) => jobs.push({ path, key, name })));
}
console.log(`${jobs.length} faults`);
let same = 0;
await Promise.all(Array.from({ length: 6 }, async () => {
  while (jobs.length) {
    const { path, key, name } = jobs.shift();
    const look = async () => {
      const port = await visit(PORT, path, key, FAULTS[name]);
      const master = await visit(MASTER, path, key, FAULTS[name]);
      return [
        port.during !== master.during && `during ${differ(port.during, master.during)}`,
        port.after !== master.after && `after ${differ(port.after, master.after)}`,
        `${port.thrown}` !== `${master.thrown}` && `thrown "${port.thrown}" / "${master.thrown}"`,
        port.sent > master.sent + 3 && `requests ${port.sent} / ${master.sent}`,
      ].filter(Boolean);
    };
    let found = await look();
    // Seen twice, or it was the moment
    if (found.length) found = await look();
    if (found.length) console.log(`${path} | ${key} | ${name}: ${found.join("; ")}`);
    else same += 1;
  }
}));
console.log(`${same} the same`);
await browser.close();
