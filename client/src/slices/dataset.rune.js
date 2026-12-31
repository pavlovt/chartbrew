import { $derived, $state } from "@re-runes/react";

import {
  answered, checked, onSignOut, request, write,
} from "../api.rune";
import freeze from "../modules/freeze";
import { selectTeam } from "./team.rune";

// `teamId` is the team that the lists were last asked for. `loading` is shared by the thunks of `dataset.rune.js`,
// `datasetRequests.rune.js` and `datasetVariables.rune.js`.
const ui = $state({ loading: false, teamId: null });
// Raw: a dataset holds the rows of its requests, and a deep state copies every part of them to show it (C-14).
// Frozen, as Redux had them: re-runes looks into every row that is not frozen on each render (C-15).
let data = $state.raw([]);
let responses = $state.raw([]);
let session = 0;

const empty = (teamId) => {
  ui.teamId = teamId;
  data = [];
  responses = [];
};
export const clearDatasets = () => empty(null);

onSignOut(() => {
  session += 1;
  ui.loading = false;
  clearDatasets();
});

export const ofThisTeam = ({ team_id }) => !team_id || `${ui.teamId}` === `${team_id}`;
export const startLoading = () => {
  ui.loading = true;
};

// A thunk that `loading` follows. `keep` takes the answer over, unless the user has left, or has asked for the
// datasets of another team: a late answer or failure then changes nothing, `loading` neither.
export const tracked = (send, keep, begin = startLoading) => write(async (input) => {
  const asked = session;
  const done = (change) => {
    if (asked !== session || !ofThisTeam(input)) return;
    ui.loading = false;
    change?.();
  };
  begin(input);
  try {
    const answer = await send(input);
    done(() => keep(answer, input));
    return answer;
  } catch (error) {
    done();
    throw error;
  }
});

export const datasetUrl = ({ team_id, dataset_id }) => `/team/${team_id}/datasets/${dataset_id}`;
export const send = (url, options, text) => checked(url, options, () => text);

// A request to the data source never rejects: what went wrong is in the answer, next to the status.
export const outcome = async (url, body) => {
  let status = { statusCode: 500, statusText: "Internal Server Error" };
  try {
    const response = await request(url, { method: "POST", body });
    status = { statusCode: response.status, statusText: response.statusText };
    return { data: response.ok ? await response.json() : await response.text(), status };
  } catch (error) {
    return { data: error, status };
  }
};

// `edit` gives a new dataset. The id is compared as it is: "5" is not the dataset 5.
export const changeDataset = (id, edit) => {
  data = freeze(data.map((dataset) => (dataset.id === id ? edit(dataset) : dataset)));
};

const put = (next, merged = () => next) => {
  if (data.some((dataset) => dataset.id === next.id)) changeDataset(next.id, merged);
  else data = freeze([...data, next]);
};

const FAILED = "Failed to fetch datasets";

export const getDatasets = tracked(({ team_id }) => send(`/team/${team_id}/datasets`, {}, FAILED), (datasets) => {
  data = freeze(datasets);
}, ({ team_id }) => {
  startLoading();
  if (`${ui.teamId}` !== `${team_id}`) empty(team_id);
  ui.teamId = team_id;
});

export const getDataset = tracked((input) => send(datasetUrl(input), {}, FAILED), (dataset) => put(dataset));

export const saveNewDataset = tracked(
  ({ team_id, data }) => send(`/team/${team_id}/datasets`, { method: "POST", body: data }, FAILED),
  (dataset) => put(dataset),
);

export const updateDataset = tracked(
  (input) => send(datasetUrl(input), { method: "PUT", body: input.data }, FAILED),
  // The answer has the data requests without the rows of their last run
  (next) => put(next, (dataset) => ({
    ...dataset,
    ...next,
    DataRequests: next.DataRequests?.map((item) => ({
      ...item,
      response: dataset.DataRequests?.find((old) => old.id === item.id)?.response || item.response,
    })),
  })),
);

export const deleteDataset = tracked(
  (input) => send(datasetUrl(input), { method: "DELETE" }, FAILED),
  (_, { dataset_id }) => {
    data = freeze(data.filter((dataset) => dataset.id !== dataset_id));
  },
);

export const duplicateDataset = tracked(
  (input) => send(`${datasetUrl(input)}/duplicate`, { method: "POST", body: { name: input.name } }, "Failed to duplicate dataset"),
  (dataset) => {
    data = freeze([dataset, ...data]);
  },
);

export const runRequest = tracked(async (input) => {
  const { data, status } = await outcome(`${datasetUrl(input)}/request`, { getCache: input.getCache });
  return { ...data, status };
}, ({ data }, input) => {
  const next = { data, dataset_id: parseInt(input.dataset_id, 10) };
  const isSame = (response) => response.dataset_id === next.dataset_id;
  responses = freeze(responses.some(isSame)
    ? responses.map((response) => (isSame(response) ? next : response))
    : [...responses, next]);
});

export const getRelatedCharts = write((input) => answered(`${datasetUrl(input)}/charts`));

export const deleteDrafts = write(({ team_id }) => (
  send(`/team/${team_id}/datasets/drafts`, { method: "DELETE" }, "Failed to delete drafts")
));

// Nothing is shown until the lists are those of the active team. The lists are derived, so that a component gets
// the same array again until it changes.
const NONE = [];
const isShown = $derived(Boolean(selectTeam()?.id && ui.teamId) && `${selectTeam().id}` === `${ui.teamId}`);
const shown = $derived(isShown ? data : NONE);
const published = $derived(shown.filter((dataset) => !dataset.draft));
const shownResponses = $derived(isShown ? responses : NONE);

export const selectDatasets = () => shown;
export const selectDatasetsNoDrafts = () => published;
export const selectResponses = () => shownResponses;
export const selectDatasetsLoading = () => ui.loading;
export const selectDataRequests = (datasetId) => (
  shown.find((dataset) => dataset.id === parseInt(datasetId, 10))?.DataRequests || NONE
);
// The two that the dataset pages use look at the id only, not at the active team.
export const selectDataset = (id) => data.find((dataset) => `${dataset.id}` === `${id}`);
export const selectDatasetResponse = (id) => responses.find((response) => `${response.dataset_id}` === `${id}`)?.data;
