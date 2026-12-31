const { defineConfig } = require("../../server/node_modules/@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: "smoke.spec.js", // x14/ holds test files for another runner
  workers: 1,
  fullyParallel: false,
  timeout: 120000,
  expect: { timeout: 20000 },
  reporter: "list",
  use: {
    baseURL: "http://localhost:3200",
    viewport: { width: 1440, height: 900 },
    // The Home greeting types itself out letter by letter unless motion is reduced
    contextOptions: { reducedMotion: "reduce" },
    trace: "retain-on-failure",
    // Set CB_CHROMIUM to use a browser that is already installed instead of Playwright's own revision
    launchOptions: process.env.CB_CHROMIUM ? { executablePath: process.env.CB_CHROMIUM } : {},
  },
});
