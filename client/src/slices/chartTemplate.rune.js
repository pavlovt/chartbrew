import { $state } from "@re-runes/react";

import { api, onSignOut, read, resource, visitor, write } from "../api.rune";

// What listChartTemplates was last asked for.
const asked = $state({ team_id: null, source: null });

// The three operations share one error, which each of them empties when it starts.
const initialState = { error: null, active: null, createResult: null };
const ui = $state({ ...initialState });

const templates = resource(
  () => asked.team_id && {
    url: `/team/${asked.team_id}/chart-templates`,
    query: { source: asked.source || undefined },
  },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
  asked.source = null;
  Object.assign(ui, initialState);
});

// The components show the text of the error: the status text, or what the fetch threw.
const textOf = (failure) => (failure.kind === "http" ? failure.statusText : failure.cause?.message || failure.message);

const tracked = (send, messageOf = textOf) => write(async (input) => {
  ui.error = null;
  try {
    return await send(input);
  } catch (failure) {
    ui.error = messageOf(failure);
    throw new Error(ui.error);
  }
});

const list = read(templates, ({ team_id, source }) => {
  asked.team_id = team_id;
  asked.source = source;
});

export const listChartTemplates = tracked((input) => list.unwrap(input));

// Several run at once, and each caller gets its own answer: so not a `resource`.
export const getChartTemplate = tracked(async ({ team_id, source, slug }) => {
  const template = await api.get(`/team/${team_id}/chart-templates/${source}/${slug}`);
  ui.active = template;
  return template;
});

export const createFromChartTemplate = tracked(async ({ team_id, source, slug, data }) => {
  ui.createResult = null;
  const result = await api.post(`/team/${team_id}/chart-templates/${source}/${slug}/create`, data, { invalidates: false });
  ui.createResult = result;
  return result;
}, (failure) => failure.data?.error || textOf(failure));

export function clearChartTemplateResult() {
  ui.createResult = null;
  ui.error = null;
}

export const selectChartTemplates = () => templates.current;
export const selectActiveChartTemplate = () => ui.active;
export const selectChartTemplateResult = () => ui.createResult;
export const selectChartTemplatesLoading = () => (
  listChartTemplates.pending || getChartTemplate.pending || createFromChartTemplate.pending
);
export const selectChartTemplatesError = () => ui.error;
