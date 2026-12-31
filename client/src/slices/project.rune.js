import { $state } from "@re-runes/react";

import { checked, onSignOut, write } from "../api.rune";
import { showCharts } from "./publicDashboard.rune";

// The list is state and not a resource: ProjectBoard aborts one read of it, and `loading` and `error` are
// shared by all thunks of the three project files.
const ui = $state({
  loading: false, error: false, active: {}, data: [],
});
let session = 0;

onSignOut(() => {
  session += 1;
  Object.assign(ui, {
    loading: false, error: false, active: {}, data: [],
  });
});

// A thunk that `loading` and `error` follow. `keep` takes the answer over, unless the user has left.
export const tracked = (send, keep = () => {}) => write(async (input) => {
  const asked = session;
  const ifHere = (change) => {
    if (asked === session) change();
  };
  ui.loading = true;
  try {
    const answer = await send(input);
    ifHere(() => keep(answer, input));
    return answer;
  } catch (error) {
    ifHere(() => {
      ui.error = true;
    });
    throw error;
  } finally {
    ifHere(() => {
      ui.loading = false;
    });
  }
});

const statusText = (response) => response.statusText;
export const send = (url, options) => checked(url, options, statusText);

// A change to a part of a project, in the active one and in the list. `edit` gives a new project.
export const changeProject = (projectId, edit) => {
  ui.active = edit(ui.active);
  ui.data = ui.data.map((project) => (project.id === projectId ? edit(project) : project));
};

const replaceInList = (next) => {
  ui.data = ui.data.map((project) => (project.id === next.id ? next : project));
};
const replace = (next) => {
  replaceInList(next);
  if (ui.active.id === next.id) ui.active = next;
};

const readProjects = tracked(
  ({ team_id, signal }) => send(`/project/team/${team_id}`, { signal }),
  (projects) => {
    ui.error = false;
    ui.data = projects;
  },
);

const asking = (ask) => (input) => {
  ui.error = false;
  return ask(input);
};
export const getProjects = { run: asking(readProjects.run), unwrap: asking(readProjects.unwrap) };

export const getProject = tracked(
  ({ project_id, configurationOnly, signal }) => (
    send(`/project/${project_id}${configurationOnly ? "?view=configuration" : ""}`, { signal })
  ),
  (project, { active }) => {
    if (active && ui.data.some((item) => item.id === project.id)) ui.active = project;
    replaceInList(project);
    if (ui.data.length === 0) ui.data = [project];
    if (!ui.active.id || ui.active.id === project.id) ui.active = project;
  },
);

export const saveDashboardLayout = write(async ({ projectId, data }) => {
  const asked = session;
  const project = await checked(`/project/${projectId}/layout`, { method: "PUT", body: data }, async (response) => (
    (await response.json()).message || "The layout could not be saved. Try again."
  ));
  showCharts(project.Charts);
  if (asked === session) replace(project);
  return project;
});

export const createProject = tracked(({ data }) => send("/project", { method: "POST", body: data }), (project) => {
  ui.data = [...ui.data, project];
});

export const updateProject = tracked(
  ({ project_id, data }) => send(`/project/${project_id}`, { method: "PUT", body: data }),
  replace,
);

export const updateProjectLogo = tracked(({ project_id, logo }) => {
  const body = new FormData();
  body.append("file", logo[0]);
  return send(`/project/${project_id}/logo`, { method: "POST", body });
}, replaceInList);

export const removeProject = tracked(
  ({ project_id }) => send(`/project/${project_id}`, { method: "DELETE" }),
  (_, { project_id }) => {
    ui.data = ui.data.filter((project) => project.id !== project_id);
  },
);

export const takeSnapshot = write(({ project_id, options }) => (
  send(`/project/${project_id}/snapshot`, { method: "POST", body: options })
));

export const generateDashboard = write(({ project_id, data, template }) => (
  send(`/project/${project_id}/template/${template}`, { method: "POST", body: data })
));

export const changeActiveProject = (id) => {
  const found = ui.data.find((project) => project.id === parseInt(id, 10));
  if (found) ui.active = found;
};

export const selectProjects = () => ui.data;
export const selectProject = () => ui.active;
export const selectProjectsLoading = () => ui.loading;
export const selectProjectsError = () => ui.error;
