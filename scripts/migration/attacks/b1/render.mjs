// Runs every attack of the page: node scripts/migration/attacks/b1/render.mjs <address or built folder> [rows]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("../../../../server/node_modules/@playwright/test");
const [target, rows = "10000"] = process.argv.slice(2);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
let address = target;
let server;
if (!target.startsWith("http")) {
  server = createServer(async (request, response) => {
    const file = path.join(target, request.url.split("?")[0].replace(/\/$/, "/index.html"));
    const body = await readFile(file).catch(() => null);
    response.writeHead(body ? 200 : 404, { "content-type": types[path.extname(file)] || "text/plain" }).end(body || "");
  });
  await new Promise((done) => { server.listen(0, done); });
  address = `http://localhost:${server.address().port}/`;
}
const browser = await chromium.launch({ executablePath: process.env.CB_CHROMIUM });
const page = await browser.newPage();
const told = new Set();
page.on("pageerror", (error) => told.add(`page error: ${error.message}`));
page.on("console", (m) => { if (["error", "warning"].includes(m.type())) told.add(m.text().slice(0, 300)); });
await page.goto(`${address}?rows=${rows}`);
await page.waitForFunction(() => window.ready, null, { timeout: 120000 }).catch(() => told.add("the page did not start"));
for (const name of await page.evaluate(() => window.names || [])) {
  const result = await page.evaluate((n) => window.attack(n), name).catch((error) => `THREW ${error.message.slice(0, 200)}`);
  process.stdout.write(`${name}: ${result}\n`);
}
for (const line of told) process.stdout.write(`! ${line}\n`);
await browser.close();
server?.close();
