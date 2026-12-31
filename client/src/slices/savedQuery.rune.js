import { $state } from "@re-runes/react";

import { api, onSignOut, read, resource, visitor, write } from "../api.rune";

// What getSavedQueries was last asked for.
const asked = $state({ team_id: null, type: null });

const savedQueries = resource(
  () => asked.team_id && { url: `/team/${asked.team_id}/savedQuery`, query: { type: asked.type } },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
  asked.type = null;
});

export const getSavedQueries = read(savedQueries, ({ team_id, type }) => {
  asked.team_id = team_id;
  asked.type = type;
});

export const createSavedQuery = write(async ({ team_id, data }) => {
  const saved = await api.post(`/team/${team_id}/savedQuery`, data, { invalidates: false });
  savedQueries.set([...savedQueries.current, saved]);
  return saved;
});

export const updateSavedQuery = write(async ({ team_id, data }) => {
  const saved = await api.put(`/team/${team_id}/savedQuery/${data.id}`, data, { invalidates: false });
  savedQueries.set(savedQueries.current.map((item) => (item.id === saved.id ? saved : item)));
  return saved;
});

export const deleteSavedQuery = write(async ({ team_id, id }) => {
  const answer = await api.delete(`/team/${team_id}/savedQuery/${id}`, { invalidates: false });
  savedQueries.set(savedQueries.current.filter((item) => item.id !== id));
  return answer;
});

export const selectSavedQueries = () => savedQueries.current;
