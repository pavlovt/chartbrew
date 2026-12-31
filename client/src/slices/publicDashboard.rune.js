import { request, write } from "../api.rune";
import { readShopifyReport } from "../sources/shopify/shopify-report-access";

const listeners = [];

// For the charts, still in Redux, that a dashboard comes with.
export const onCharts = (listener) => {
  listeners.push(listener);
};
export const showCharts = (charts) => listeners.forEach((listener) => listener(charts));

// The `cache` option of a call is the one of torioki, so the mode of `fetch` is given here.
const fetchFresh = (input, init) => fetch(input, { ...init, cache: "no-store" });

const SECRETS = ["token", "pass", "password"];

function search({ token, queryParams, configurationOnly }) {
  const params = new URLSearchParams(token ? { token } : {});
  Object.entries(queryParams || {})
    .filter(([key]) => !SECRETS.includes(key))
    .forEach(([key, value]) => params.append(key, value));
  if (configurationOnly) params.set("view", "configuration");
  return `${params}` && `?${params}`;
}

// What a visitor reads. The message of a refusal is its status. After `signal` aborts, no charts are shown.
const visit = (path) => write(async (input) => {
  const { password, configurationOnly, signal } = input;
  const response = await request(`${path(input)}${search(input)}`, {
    headers: { "Cache-Control": "no-cache", ...(password && { pass: password }) },
    fetch: fetchFresh,
    signal,
  });
  if (!response.ok) throw new Error(response.status);

  const project = await response.json();
  if (project.Charts) {
    signal?.throwIfAborted();
    showCharts(project.Charts.map((chart) => ({
      ...chart, initialDataPending: Boolean(configurationOnly) && chart.type !== "markdown",
    })));
  }
  return project;
});

export const getPublicDashboard = visit(({ brewName }) => `/project/dashboard/${brewName}`);

export const getReport = visit(({ brewName, queryParams }) => (
  queryParams?.accessToken ? `/project/dashboard/${brewName}` : `/project/${brewName}/report`
));

export const getShopifyReport = write(async ({ signal }) => {
  const project = await readShopifyReport();
  signal.throwIfAborted();
  showCharts(project.Charts.map((chart) => ({ ...chart, initialDataPending: chart.type !== "markdown" })));
  return project;
});
