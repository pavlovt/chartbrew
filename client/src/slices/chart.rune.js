import { $state } from "@re-runes/react";
import { nanoid } from "nanoid";

import { chartRequest } from "../api/chartHistory";
import { checked, onSignOut, write } from "../api.rune";
import { getAuthToken } from "../modules/auth";
import freeze from "../modules/freeze";

const ui = $state({ loading: false });
// Raw: a chart holds all its rows, and ECharts and cloneDeep get the plain objects. Frozen as well, or each
// render would go through all of them (C-15). So nothing may change in place: each change makes a new list,
// which the effects of the editor count on too.
let charts = $state.raw(freeze([]));
const keep = (next) => {
  charts = freeze(next);
};
let session = 0;
const saves = new Map();

onSignOut(() => {
  session += 1;
  ui.loading = false;
  keep([]);
});

// A thunk that `loading` follows. The cases of the reducer get the input and the id of the run; none of them
// is called after the user has left.
export const tracked = (send, { pending, fulfilled, rejected } = {}) => write(async (input) => {
  const asked = session;
  const id = nanoid();
  const ended = (change) => {
    if (asked !== session) return;
    ui.loading = false;
    change?.();
  };
  ui.loading = true;
  pending?.(input, id);
  try {
    const answer = await send(input, id);
    ended(() => fulfilled?.(answer, input, id));
    return answer;
  } catch (error) {
    ended(() => rejected?.(error, input, id));
    throw error;
  }
});

const message = async (response) => (await response.json()).message;
export const send = (url, options) => checked(url, options, message);

export const changeCharts = (is, edit) => {
  keep(charts.map((chart) => (is(chart) ? edit(chart) : chart)));
};
export const changeChart = (id, edit) => changeCharts((chart) => chart.id === id, edit);

// An answer that is older than what is shown only ends the loading
export const merge = (answer, extra) => changeChart(answer.id, (chart) => (
  answer.configurationVersion < chart.configurationVersion
    ? { ...chart, loading: false } : { ...chart, ...answer, ...extra }
));

export const setCharts = (next) => {
  keep(next);
};
export const updateLocalChart = ({ id, data }) => changeChart(id, (chart) => ({ ...chart, ...data }));
export const stageChart = (chart) => {
  keep([chart, ...charts]);
};
export const clearStagedCharts = () => {
  keep(charts.filter((chart) => !chart.staged));
};

// The saves of a chart go one after the other, each with the version that the one before it made.
export const saveChart = ({ project_id, chart_id }, operationId, suffix, method, data) => {
  const id = Number(chart_id);
  const shown = charts.find((chart) => chart.id === id);
  const previous = saves.get(id) || Promise.resolve({ configurationVersion: shown?.configurationVersion });
  const saving = previous.then(async ({ configurationVersion: expectedVersion }) => {
    const result = await chartRequest(project_id, id, suffix, method, { ...data, expectedVersion, operationId });
    updateLocalChart({ id, data: { configurationVersion: result.configurationVersion } });
    return result;
  });
  saves.set(id, saving);
  const clear = () => {
    if (saves.get(id) === saving) saves.delete(id);
  };
  saving.then(clear, clear);
  return saving;
};

const loading = ({ chart_id }) => changeChart(chart_id, (chart) => ({ ...chart, loading: true }));
const loaded = (_, { chart_id }) => changeChart(chart_id, (chart) => ({ ...chart, loading: false }));
export const chartLoading = { pending: loading, rejected: loaded };

export const getChart = tracked(({ project_id, chart_id, password, signal }) => send(
  password || !getAuthToken() ? `/chart/${chart_id}?password=${password}` : `/project/${project_id}/chart/${chart_id}`,
  { signal },
), {
  ...chartLoading,
  fulfilled: (chart) => merge(chart, { loading: false, initialDataPending: false, initialDataError: false }),
});

export const getProjectCharts = tracked(({ project_id }) => send(`/project/${project_id}/chart`), { fulfilled: setCharts });

export const createChart = tracked(
  ({ project_id, data }) => send(`/project/${project_id}/chart`, { method: "POST", body: data }),
  {
    fulfilled: (chart) => {
      keep([...charts, chart]);
    },
  },
);

export const updateChart = tracked(({ data, justUpdates, ...input }, id) => (
  saveChart(input, id, justUpdates ? "?justUpdates=true" : "", "PUT", data)
), { fulfilled: (chart) => merge(chart) });

export const repairChartVisualization = tracked(({ binding_id, ...input }, id) => (
  saveChart(input, id, "/visualization/repair", "POST", { bindingId: binding_id })
), { fulfilled: (chart) => merge(chart) });

export const changeOrder = tracked(async ({ project_id, chart_id, otherId }) => {
  const answer = await send(`/project/${project_id}/chart/${chart_id}/order`, { method: "PUT", body: { otherId } });
  getProjectCharts.run({ project_id });
  return answer;
});

export const removeChart = tracked(
  ({ project_id, chart_id }) => send(`/project/${project_id}/chart/${chart_id}`, { method: "DELETE" }),
  {
    fulfilled: (_, { chart_id }) => {
      keep(charts.filter((chart) => chart.id !== chart_id));
    },
  },
);

export const selectCharts = () => charts;
export const selectChart = (id) => charts.find((chart) => chart.id === parseInt(id, 10));
export const selectChartsLoading = () => ui.loading;
