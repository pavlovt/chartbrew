import { changeProject, send, tracked } from "./project.rune";

// The share links of a dashboard, and what a link may show.
const editPolicies = (projectId, edit) => changeProject(projectId, (project) => ({
  ...project, SharePolicies: edit(project.SharePolicies || []),
}));

export const createSharePolicy = tracked(
  ({ project_id }) => send(`/project/${project_id}/share/policy`, { method: "POST" }),
  (policy, { project_id }) => editPolicies(project_id, (list) => [...list, policy]),
);

export const getSharePolicies = tracked(
  ({ project_id }) => send(`/project/${project_id}/share/policy`),
  (policies, { project_id }) => editPolicies(project_id, () => policies),
);

export const updateSharePolicy = tracked(
  ({ project_id, policy_id, data }) => (
    send(`/project/${project_id}/share/policy/${policy_id}`, { method: "PUT", body: data })
  ),
  (next, { project_id }) => (
    editPolicies(project_id, (list) => list.map((policy) => (policy.id === next.id ? next : policy)))
  ),
);

export const deleteSharePolicy = tracked(
  ({ project_id, policy_id }) => send(`/project/${project_id}/share/policy/${policy_id}`, { method: "DELETE" }),
  (_, { project_id, policy_id }) => (
    editPolicies(project_id, (list) => list.filter((policy) => policy.id !== policy_id))
  ),
);

export const generateShareToken = tracked(({ project_id, data }) => (
  send(`/project/${project_id}/share/token`, { method: "POST", body: data })
));
