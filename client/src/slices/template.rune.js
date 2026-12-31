import { $state } from "@re-runes/react";

import { api, onSignOut, patch, read, resource, visitor, write } from "../api.rune";

// What getTemplates was last asked for.
const asked = $state({ team_id: null });

const templates = resource(
  () => asked.team_id && { url: `/team/${asked.team_id}/template` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

onSignOut(() => {
  asked.team_id = null;
});

export const getTemplates = read(templates, (team_id) => {
  asked.team_id = team_id;
});

export const createTemplate = write(async ({ team_id, project_id, name }) => {
  const created = await api.post(`/team/${team_id}/template`, { project_id, name }, { invalidates: false });
  patch(templates, (list) => [...list, created]);
  return created;
});

export const deleteTemplate = write(async ({ team_id, template_id }) => {
  const answer = await api.delete(`/team/${team_id}/template/${template_id}`, { invalidates: false });
  patch(templates, (list) => list.filter((template) => template.id !== template_id));
  return answer;
});

export const getProjectTemplate = write(({ team_id, project_id }) => (
  api.get(`/team/${team_id}/template/generate/${project_id}`)
));

export const selectTemplates = () => templates.current;
export const selectTemplatesLoading = () => templates.loading || createTemplate.pending || deleteTemplate.pending;
