// B4: the pages for visitors, next to a session. The first user's dashboard and its charts are public for the time of the run.
//   node public.mjs [port] [master]
import { randomUUID } from "node:crypto";

import { browser, call, context, go, kept, open, other, owner, project, quiet, text } from "./common.mjs";

const [PORT = "http://localhost:3200", MASTER = "http://localhost:3210"] = process.argv.slice(2);
const { brewName } = await call(owner.token, `/project/${project.id}`);
const charts = await call(owner.token, `/project/${project.id}/chart`);
const names = charts.map(({ name }) => name).filter(Boolean);
const whose = ({ token }) => {
  if (!token) return "none";
  if (token.includes(owner.token)) return "first";
  return token.includes(other.token) ? "second" : "no user";
};
const visitors = { nobody: null, first: owner.token, second: other.token };

async function look(app, token, isPublic) {
  const made = await context(app, token);
  const page = await open(made);
  const result = {};
  for (const [name, path] of Object.entries({ b: `/b/${brewName}`, report: `/report/${brewName}`, embedded: `/chart/${charts[0].id}/embedded` })) {
    page.sent.length = 0;
    await page.goto(`${app}${path}`);
    await quiet(page, 1500);
    const body = await text(page);
    result[name] = {
      text: body.slice(0, 45), charts: names.filter((one) => body.includes(one)).length,
      sent: [...new Set(page.sent.map((one) => `${one.path.replace(/\?.*/, "").replace(/\d+/g, ":n")}=${whose(one)}`))].sort().join(" "),
    };
  }
  if (token === other.token && isPublic) {
    await page.goto(`${app}/b/${brewName}`); await quiet(page, 1000);
    await go(page, "/dashboards"); await quiet(page, 1500);
    const mine = (await call(other.token, "/team"))[0].Projects?.find(({ ghost }) => !ghost);
    if (mine) await go(page, `/dashboard/${mine.id}`);
    await quiet(page, 1500);
    const body = await text(page);
    result.back = { at: new URL(page.url()).pathname, ofFirst: ["Sales dashboard", ...names].filter((one) => body.includes(one)) };
  }
  result.keys = Object.keys((await kept(page)).local).join();
  result.errors = page.failures;
  await made.close();
  return result;
}

const share = async (one, isPublic, draft) => {
  const { configurationVersion } = (await call(owner.token, `/project/${project.id}/chart`)).find(({ id }) => id === one.id);
  await call(owner.token, `/project/${project.id}/chart/${one.id}`, "PUT", { public: isPublic, draft, expectedVersion: configurationVersion, operationId: randomUUID() });
};

try {
  for (const one of charts) await share(one, true, false);
  console.log("public charts", (await call(owner.token, `/project/${project.id}/chart`)).filter((one) => one.public && !one.draft).length, "of", charts.length);
  for (const isPublic of [true, false]) {
    await call(owner.token, `/project/${project.id}`, "PUT", { public: isPublic });
    for (const [visitor, token] of Object.entries(visitors)) {
      const [port, master] = [await look(PORT, token, isPublic), await look(MASTER, token, isPublic)];
      console.log(isPublic ? "public" : "private", visitor);
      for (const part of Object.keys(port)) {
        const [a, b] = [JSON.stringify(port[part]), JSON.stringify(master[part])];
        console.log(`  ${part}: ${a === b ? "same" : "DIFFERS"} ${a.slice(0, 260)}${a === b ? "" : `\n    master ${b.slice(0, 260)}`}`);
      }
    }
  }
} finally {
  await call(owner.token, `/project/${project.id}`, "PUT", { public: project.public });
  for (const one of charts) await share(one, Boolean(one.public), one.draft);
  console.log("public charts after", (await call(owner.token, `/project/${project.id}/chart`)).filter((one) => one.public || !one.draft).length);
}
await browser.close();
