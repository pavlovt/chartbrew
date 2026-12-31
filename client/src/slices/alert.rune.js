import { $state } from "@re-runes/react";

import { api, onSignOut, patch, read, resource, visitor, write } from "../api.rune";

// What getChartAlerts was last asked for.
const asked = $state({ project_id: null, chart_id: null });

const alerts = resource(
  () => asked.chart_id && { url: `/project/${asked.project_id}/chart/${asked.chart_id}/alert` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.project_id = null;
  asked.chart_id = null;
});

export const getChartAlerts = read(alerts, ({ project_id, chart_id }) => {
  asked.project_id = project_id;
  asked.chart_id = chart_id;
});

export const createAlert = write(async ({ project_id, chart_id, data }) => {
  const created = await api.post(`/project/${project_id}/chart/${chart_id}/alert`, data, { invalidates: false });
  patch(alerts, (list) => [...list, created]);
  return created;
});

export const updateAlert = write(async ({ project_id, chart_id, data }) => {
  const updated = await api.put(`/project/${project_id}/chart/${chart_id}/alert/${data.id}`, data, { invalidates: false });
  patch(alerts, (list) => list.map((alert) => (alert.id === updated.id ? updated : alert)));
  return updated;
});

export const deleteAlert = write(async ({ project_id, chart_id, alert_id }) => {
  const answer = await api.delete(`/project/${project_id}/chart/${chart_id}/alert/${alert_id}`, { invalidates: false });
  patch(alerts, (list) => list.filter((alert) => alert.id !== alert_id));
  return answer;
});

export function clearAlerts() {
  alerts.set([]);
}

export const selectAlerts = () => alerts.current;
