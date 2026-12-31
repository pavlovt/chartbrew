import { $state } from "@re-runes/react";

import { api, onSignOut, read, resource, visitor, write } from "../api.rune";

// What getTeamIntegrations was last asked for.
const asked = $state({ team_id: null });

const integrations = resource(
  () => asked.team_id && { url: `/team/${asked.team_id}/integration` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
});

const replaced = (next) => integrations.current.map((integration) => (integration.id === next.id ? next : integration));

export const getTeamIntegrations = read(integrations, ({ team_id }) => {
  asked.team_id = team_id;
});

export const getIntegration = write(async ({ team_id, integration_id }) => {
  const found = await api.get(`/team/${team_id}/integration/${integration_id}`);
  const known = integrations.current.some((integration) => integration.id === found.id);
  integrations.set(known ? replaced(found) : [...integrations.current, found]);
  return found;
});

export const createIntegration = write(async ({ data }) => {
  const created = await api.post(`/team/${data?.team_id}/integration`, data, { invalidates: false });
  integrations.set([...integrations.current, created]);
  return created;
});

export const updateIntegration = write(async ({ team_id, integration_id, data }) => {
  const updated = await api.put(`/team/${team_id}/integration/${integration_id}`, data, { invalidates: false });
  integrations.set(replaced(updated));
  return updated;
});

export const deleteIntegration = write(async ({ team_id, integration_id }) => {
  const answer = await api.delete(`/team/${team_id}/integration/${integration_id}`, { invalidates: false });
  integrations.set(integrations.current.filter((integration) => integration.id !== integration_id));
  return { id: integration_id, data: answer };
});

export const getIntegrationChannels = write(({ integration_id, team_id }) => (
  api.get(`/apps/slack/${integration_id}/channels`, { query: { team_id } })
));

export function clearIntegrations() {
  integrations.set([]);
}

export const selectIntegrations = () => integrations.current;
