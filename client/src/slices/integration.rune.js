import { $state } from "@re-runes/react";

import { api, onSignOut, patch, read, resource, visitor, write } from "../api.rune";

// What getTeamIntegrations was last asked for.
const asked = $state({ team_id: null });

const integrations = resource(
  () => asked.team_id && { url: `/team/${asked.team_id}/integration` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
});

const replaced = (list, next) => list.map((integration) => (integration.id === next.id ? next : integration));

export const getTeamIntegrations = read(integrations, ({ team_id }) => {
  asked.team_id = team_id;
});

export const getIntegration = write(async ({ team_id, integration_id }) => {
  const found = await api.get(`/team/${team_id}/integration/${integration_id}`);
  patch(integrations, (list) => (
    list.some((integration) => integration.id === found.id) ? replaced(list, found) : [...list, found]
  ));
  return found;
});

export const createIntegration = write(async ({ data }) => {
  const created = await api.post(`/team/${data?.team_id}/integration`, data, { invalidates: false });
  patch(integrations, (list) => [...list, created]);
  return created;
});

export const updateIntegration = write(async ({ team_id, integration_id, data }) => {
  const updated = await api.put(`/team/${team_id}/integration/${integration_id}`, data, { invalidates: false });
  patch(integrations, (list) => replaced(list, updated));
  return updated;
});

export const deleteIntegration = write(async ({ team_id, integration_id }) => {
  const answer = await api.delete(`/team/${team_id}/integration/${integration_id}`, { invalidates: false });
  patch(integrations, (list) => list.filter((integration) => integration.id !== integration_id));
  return { id: integration_id, data: answer };
});

export const getIntegrationChannels = write(({ integration_id, team_id }) => (
  api.get(`/apps/slack/${integration_id}/channels`, { query: { team_id } })
));

export function clearIntegrations() {
  integrations.set([]);
}

export const selectIntegrations = () => integrations.current;
