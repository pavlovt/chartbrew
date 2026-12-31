import { changeProject, send, tracked } from "./project.rune";

// The variables and the shared filters of a dashboard.
const editVariables = (projectId, edit) => changeProject(projectId, (project) => ({
  ...project, Variables: edit(project.Variables),
}));
const editFilters = (projectId, edit) => changeProject(projectId, (project) => ({
  ...project, DashboardFilters: edit(project.DashboardFilters),
}));

export const createVariable = tracked(
  ({ project_id, data }) => send(`/project/${project_id}/variables`, { method: "POST", body: data }),
  (variable, { project_id }) => editVariables(project_id, (list) => [...list, variable]),
);

export const deleteVariable = tracked(
  ({ project_id, variable_id }) => send(`/project/${project_id}/variables/${variable_id}`, { method: "DELETE" }),
  (_, { project_id, variable_id }) => (
    editVariables(project_id, (list) => list.filter((variable) => variable.id !== variable_id))
  ),
);

export const createDashboardFilter = tracked(
  ({ project_id, configuration, onReport, dashboard_filter_id }) => send(`/project/${project_id}/dashboard-filter`, {
    method: "POST",
    body: { configuration, onReport, ...(dashboard_filter_id && { id: dashboard_filter_id }) },
  }),
  (filter, { project_id }) => editFilters(project_id, (list) => [...(list || []), filter]),
);

export const updateDashboardFilter = tracked(
  ({ project_id, dashboard_filter_id, data }) => (
    send(`/project/${project_id}/dashboard-filter/${dashboard_filter_id}`, { method: "PUT", body: data })
  ),
  (next, { project_id }) => (
    editFilters(project_id, (list) => list?.map((filter) => (filter.id === next.id ? next : filter)))
  ),
);

export const deleteDashboardFilter = tracked(
  ({ project_id, dashboard_filter_id }) => (
    send(`/project/${project_id}/dashboard-filter/${dashboard_filter_id}`, { method: "DELETE" })
  ),
  (_, { project_id, dashboard_filter_id }) => (
    editFilters(project_id, (list) => list?.filter((filter) => filter.id !== dashboard_filter_id))
  ),
);

export const reorderDashboardFilters = tracked(
  ({ project_id, filterIds }) => (
    send(`/project/${project_id}/dashboard-filters/order`, { method: "PUT", body: { filterIds } })
  ),
  (filters, { project_id }) => editFilters(project_id, () => filters),
);
