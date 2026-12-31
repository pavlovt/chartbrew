// B3: the steps of `writes.mjs` that failed now and then, many times on both builds, with the time of the API's answer.
//   node scripts/migration/attacks/b3/repeat.mjs [times] [port] [master]
import {
  api, API, browser, open, quiet, team, wait,
} from "./common.mjs";

const [times = "10", PORT = "http://localhost:3200", MASTER = "http://localhost:3210"] = process.argv.slice(2);
const name = `b3 repeat ${Date.now()}`;
const board = await api("/project", { method: "POST", body: { name, team_id: team.id } });
const result = { [PORT]: [], [MASTER]: [] };
let refused = 0;

for (let i = 0; i < Number(times); i += 1) {
  for (const app of [PORT, MASTER]) {
    const { page, context, errors } = await open(app);
    let sent = 0;
    // The first try of each write is refused
    await page.route(/\/pin(\/[\w-]+)?$/, (route) => {
      if (route.request().method() === "OPTIONS") return route.fallback();
      sent += 1;
      if (sent % 2 === 0) return route.fallback();
      refused += 1;
      return route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, json: {} });
    });
    const slowest = { ms: 0, url: "" };
    page.on("requestfinished", (request) => {
      const ms = Math.round(request.timing().responseEnd);
      if (request.url().startsWith(API) && ms > slowest.ms) Object.assign(slowest, { ms, url: request.url().replace(API, "") });
    });
    await page.goto(`${app}/dashboards`);
    const card = page.getByRole("button").filter({ has: page.getByRole("button", { name: `Open options for ${name}`, exact: true }) });
    const button = (what) => card.getByRole("button", { name: `${what} ${name}`, exact: true });
    const steps = [];
    await quiet(page);
    for (const [press, then] of [["Pin", "Unpin"], ["Unpin", "Pin"]]) {
      await button(press).click({ timeout: 15000 }).catch(() => steps.push(`no ${press}`));
      await wait(1200);
      steps.push(await button(press).count() ? "kept" : `lost ${press}`);
      await button(press).click({ timeout: 15000 }).catch(() => steps.push(`no second ${press}`));
      const start = Date.now();
      steps.push(await button(then).waitFor({ timeout: 40000 }).then(() => (Date.now() - start > 3000 ? `late ${Date.now() - start}` : "done"), () => `never ${then}`));
    }
    const seen = steps.join();
    if (seen !== "kept,done,kept,done" || errors.length) {
      result[app].push(`run ${i + 1}: ${seen}; ${sent} writes; slowest answer ${slowest.ms} ms ${slowest.url.slice(0, 50)} ${errors}`);
      // The next run starts unpinned
      const user = await api("/user/relog", { method: "POST" });
      for (const pin of (user.PinnedDashboards || []).filter((one) => one.project_id === board.id)) {
        await api(`/user/${user.id}/pin/${pin.id}`, { method: "DELETE" });
      }
    }
    await context.close();
  }
}
for (const app of [PORT, MASTER]) console.log(`${app}: ${times - result[app].length} of ${times} as expected\n   ${result[app].join("\n   ")}`);
console.log(`${refused} writes refused`);
await api(`/project/${board.id}`, { method: "DELETE" });
await browser.close();
