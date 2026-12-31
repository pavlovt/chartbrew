import { requestDashboardChartBatch } from "../api/dashboardChartBatch";
import { request, write } from "../api.rune";
import { API_HOST } from "../config/settings";
import { getAuthToken } from "../modules/auth";
import { readShopifyReport } from "../sources/shopify/shopify-report-access";
import {
  changeCharts, chartLoading, merge, selectCharts, send, tracked,
} from "./chart.rune";

const FAILED = "The chart could not be updated. Try again.";

export const generateFilterHash = (filters, variables) => (
  JSON.stringify({ filters: filters || [], variables: variables || {} })
);

// Whether the chart already shows its data with these filters
export const shouldSkipFiltering = (chart, filters, variables) => (
  Boolean(chart?.filterMetadata) && chart.filterMetadata.lastFilterHash === generateFilterHash(filters, variables)
);

// A run of a chart. Only the run that started last may change it.
const changeRun = (chartId, id, edit) => changeCharts(
  (chart) => String(chart.id) === String(chartId) && chart.initialDataRequestId === id, edit,
);
const running = ({ chart_id }, id) => changeCharts((chart) => String(chart.id) === String(chart_id), (chart) => ({
  ...chart, loading: true, initialDataRequestId: id, initialDataPending: false, initialDataError: false,
}));
const ran = (answer, id, extra) => changeRun(answer.id, id, (chart) => (
  answer.configurationVersion < chart.configurationVersion
    ? { ...chart, loading: false } : { ...chart, ...answer, ...extra, loading: false }
));

export const runQuery = tracked(async ({
  project_id, chart_id, noSource, skipParsing, getCache, filters, variables,
}) => {
  const response = await request(
    `/project/${project_id}/chart/${chart_id}/query?no_source=${noSource || false}&skip_parsing=${skipParsing || false}${getCache ? "&getCache=true" : ""}`,
    {
      method: "POST",
      body: { filters: filters && Number.isNaN(Number(filters.length)) ? [filters] : filters, variables: variables || [] },
    },
  );
  const answer = await response.json();
  if (response.ok) return answer;
  const error = new Error(answer.message || FAILED);
  throw Object.assign(error, { refusal: answer.recovery || { message: error.message } });
}, {
  pending: running,
  fulfilled: (answer, { filters, variables, skipStateUpdate }, id) => {
    if (skipStateUpdate) return;
    ran(answer, id, {
      refreshError: null,
      filterMetadata: {
        lastFilterHash: generateFilterHash(filters, variables), configurationVersion: answer.configurationVersion,
      },
    });
  },
  rejected: (error, { chart_id }, id) => changeRun(chart_id, id, (chart) => ({
    ...chart, refreshError: error.refusal || { message: FAILED }, loading: false, initialDataError: true,
  })),
});

export const runQueryWithFilters = tracked(({
  project_id, chart_id, filters, variables, shareToken, password, accessToken, refresh, getCache, cacheOnly, queryParams,
}) => {
  const search = new URLSearchParams({
    no_source: true,
    ...(shareToken && { token: shareToken }),
    ...(password && { pass: password }),
    ...(accessToken && { accessToken }),
    ...(refresh && { refresh: true }),
    ...(getCache && { getCache: true }),
    ...(cacheOnly && { cacheOnly: true }),
  });
  return send(`/project/${project_id}/chart/${chart_id}/filter?${search}`, {
    method: "POST", body: { filters, variables, queryParams },
  });
}, {
  pending: running,
  fulfilled: (answer, { filters, variables }, id) => {
    if (answer.cacheMiss) changeRun(answer.id, id, (chart) => ({ ...chart, loading: false }));
    else {
      ran(answer, id, {
        filterMetadata: {
          configurationVersion: answer.configurationVersion,
          appliedFilters: filters || [],
          appliedVariables: variables || {},
          lastFilterHash: generateFilterHash(filters, variables),
          lastUpdated: Date.now(),
        },
      });
    }
  },
  rejected: (_, { chart_id }, id) => changeRun(chart_id, id, (chart) => ({
    ...chart, loading: false, initialDataError: true,
  })),
});

export const runQueryOnPublic = tracked(({ chart_id, shareToken, ...input }) => (
  send(`/chart/${chart_id}/query`, { method: "POST", body: { ...input, token: shareToken } })
), { ...chartLoading, fulfilled: (chart) => merge(chart, { loading: false }) });

function batchRequest({ project_id, charts, publicAccess, signal }) {
  if (publicAccess?.shopify) return readShopifyReport(charts);
  let url = `${API_HOST}/project/${project_id}/chart/batch`;
  const headers = { "Content-Type": "application/json", authorization: `Bearer ${getAuthToken()}` };
  if (publicAccess) {
    const { brewName, report, password, queryParams } = publicAccess;
    const query = new URLSearchParams(queryParams);
    query.delete("pass");
    query.delete("password");
    query.delete("view");
    const path = report && !query.has("accessToken") ? `${encodeURIComponent(brewName)}/report` : `dashboard/${encodeURIComponent(brewName)}`;
    url = `${API_HOST}/project/${path}/charts?${query}`;
    if (password) headers.pass = password;
  }
  return requestDashboardChartBatch(url, { method: "POST", signal, headers, body: JSON.stringify({ charts }) });
}

// The first data of several charts. `is` says which of them still wait for this batch. A batch that has
// none left changes nothing, and the list stays the same one.
const changeBatch = (items, is, edit) => {
  const waiting = new Map(items.map((item) => [item.chart_id, item]));
  const isOne = (chart) => waiting.has(chart.id) && is(chart);
  if (selectCharts().some(isOne)) changeCharts(isOne, (chart) => ({ ...chart, ...edit(chart, waiting.get(chart.id)) }));
};

let batches = 0;
// `signal` ends the batch at once, also one from Shopify, which does not listen to it.
export const getDashboardChartBatch = write(async (input) => {
  const { charts: items, signal = new AbortController().signal } = input;
  batches += 1;
  const id = `batch ${batches}`;
  const mine = (chart) => chart.initialDataRequestId === id;
  changeBatch(items, () => true, () => ({ initialDataRequestId: id, initialDataPending: true, initialDataError: false }));
  try {
    const answer = await Promise.race([batchRequest({ ...input, signal }), new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    })]);
    changeBatch(items, mine, (chart, { filters, variables }) => {
      const result = answer.find((item) => item.id === chart.id);
      const ended = { initialDataPending: false, loading: false, initialDataError: !result?.chart || Boolean(result.error) };
      if (ended.initialDataError || result.chart.configurationVersion < chart.configurationVersion) return ended;
      return {
        ...ended,
        ...result.chart,
        filterMetadata: {
          appliedFilters: filters,
          appliedVariables: variables,
          lastFilterHash: JSON.stringify({ filters, variables }),
          configurationVersion: result.chart.configurationVersion,
          lastUpdated: Date.now(),
        },
      };
    });
    return answer;
  } catch (error) {
    changeBatch(items, mine, () => ({
      initialDataPending: false, loading: false, initialDataError: !signal.aborted,
    }));
    throw error;
  }
});

// The answer is saved whatever its status
export const exportChart = write(async ({ project_id, chartIds, filters, mode = "source" }) => {
  const response = await request(`/project/${project_id}/chart/export`, {
    method: "POST", body: { chartIds, filters, mode },
  });
  const file = await response.blob();
  const link = document.createElement("a");
  link.href = window.URL.createObjectURL(new Blob([file]));
  link.setAttribute("download", "chartbrew-export.xlsx");
  document.body.appendChild(link);
  link.click();
  link.remove();
  return file;
});
