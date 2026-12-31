import { $state } from "@re-runes/react";

import { api, onSignOut, patch, read, resource, visitor, write } from "../api.rune";

// What getTeamConnections was last asked for.
const asked = $state({ team_id: null });

const connections = resource(
  () => asked.team_id && { url: `/team/${asked.team_id}/connections` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
});

const replaced = (list, next) => list.map((connection) => (connection.id === next.id ? next : connection));

// These thunks did not look at the status: the body of a refusal was their answer too.
const request = (url, options) => api.fetch(url, { cache: false, invalidates: false, ...options });
const answered = async (url, options) => (await request(url, options)).json();

export const getTeamConnections = read(connections, ({ team_id }) => {
  asked.team_id = team_id;
});

export const getConnection = write(async ({ team_id, connection_id }) => {
  const found = await answered(`/team/${team_id}/connections/${connection_id}`);
  patch(connections, (list) => (
    list.some((connection) => connection.id === found.id) ? replaced(list, found) : [...list, found]
  ));
  return found;
});

export const addConnection = write(async ({ team_id, connection }) => {
  const created = await answered(`/team/${team_id}/connections`, { method: "POST", body: connection });
  patch(connections, (list) => [...list, created]);
  return created;
});

export const saveConnection = write(async ({ team_id, connection }) => {
  const saved = await answered(`/team/${team_id}/connections/${connection.id}`, { method: "PUT", body: connection });
  patch(connections, (list) => replaced(list, saved));
  return saved;
});

export const addFilesToConnection = write(({ team_id, connection_id, files }) => {
  const formData = new FormData();
  Object.keys(files).forEach((key) => {
    formData.append(key, files[key]);
  });
  return api.post(`/team/${team_id}/connections/${connection_id}/files`, formData, { invalidates: false });
});

// The callers of the three tests read the status and the text of the answer themselves.
export const testRequest = write(({ team_id, connection }) => (
  request(`/team/${team_id}/connections/${connection.type}/test`, { method: "POST", body: connection })
));

export const testSavedConnection = write(({ team_id, connection_id }) => (
  request(`/team/${team_id}/connections/${connection_id}/test`)
));

export const testRequestWithFiles = write(({ team_id, connection, files }) => {
  const formData = new FormData();
  formData.append("connection", JSON.stringify(connection));
  ["sslCa", "sslCert", "sslKey", "sshPrivateKey"].forEach((key) => {
    if (files[key]) formData.append(key, files[key]);
  });
  return request(`/team/${team_id}/connections/${connection.type}/test/files`, { method: "POST", body: formData });
});

export const removeConnection = write(async ({ team_id, connection_id, removeDatasets }) => {
  const answer = await answered(`/team/${team_id}/connections/${connection_id}`, {
    method: "DELETE",
    query: { removeDatasets: removeDatasets || undefined },
  });
  patch(connections, (list) => list.filter((connection) => connection.id !== connection_id));
  return answer;
});

export const runSourceAction = write(({ team_id, connection_id, action, params }) => (
  answered(`/team/${team_id}/connections/${connection_id}/source-action`, {
    method: "POST",
    body: { action, params: params || {} },
  })
));

export const duplicateConnection = write(async ({ team_id, connection_id, name }) => {
  const copy = await api.post(`/team/${team_id}/connections/${connection_id}/duplicate`, { name }, { invalidates: false });
  patch(connections, (list) => [copy, ...list]);
  return copy;
});

export function clearConnections() {
  connections.set([]);
}

export const selectConnections = () => connections.current;
