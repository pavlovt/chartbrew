// The smoke flows against another build or the dev server: B1_APP=http://localhost:3210
const config = require("../../playwright.config.js");

module.exports = {
  ...config,
  testDir: "../..",
  use: { ...config.use, baseURL: process.env.B1_APP || "http://localhost:3210" },
};
