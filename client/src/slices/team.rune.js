import { $state } from "@re-runes/react";

import { answered, checked, onSignOut, patch, read, resource, visitor, write } from "../api.rune";
import { getAuthToken } from "../modules/auth";
import { API_HOST } from "../config/settings";

// What the lists were last asked for.
const asked = $state({ teams: false, members: null });
const ui = $state({ active: {} });

const teams = resource(
  () => asked.teams && { url: "/team" },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

const members = resource(
  () => asked.members && { url: `/team/${asked.members}/members` },
  { initial: [], keepPrevious: true, staleTime: Infinity, groups: [visitor] },
);

const listeners = [];

// For a slice that is still in Redux and reads which team is the active one.
export const onActiveTeam = (listener) => {
  listeners.push(listener);
};

function activate(team) {
  ui.active = team;
  listeners.forEach((listener) => listener(team));
}

onSignOut(() => {
  asked.teams = false;
  asked.members = null;
  activate({});
});

const replaced = (next) => (list) => list.map((team) => (team.id === next.id ? next : team));
const fixed = (text) => () => text;
const bodyOr = (field, text) => async (response) => (await response.json())[field] || text;

export const getTeams = read(teams, () => {
  asked.teams = true;
});

export const getTeamMembers = read(members, ({ team_id }) => {
  asked.members = team_id;
});

export const createTeam = write(async (data) => {
  const team = await checked("/team", { method: "POST", body: data }, fixed("Error creating team"));
  patch(teams, (list) => [...list, team]);
  activate(team);
  return team;
});

export const deleteTeam = write(async (teamId) => {
  const answer = await checked(`/team/${teamId}`, { method: "DELETE" }, fixed("Error deleting team"));
  patch(teams, (list) => list.filter((team) => team.id !== answer.id));
  activate({});
  return answer;
});

export const getTeam = write(async (teamId) => {
  const team = await answered(`/team/${teamId}`);
  // A late answer for a team that the user has switched away from changes nothing.
  if (!ui.active.id || `${ui.active.id}` === `${teamId}`) activate(team);
  return team;
});

// The answer of a change to the team is the active team, and is in the list.
const changed = (send) => write(async (input) => {
  const team = await send(input);
  activate(team);
  patch(teams, replaced(team));
  return team;
});

export const updateTeam = changed(({ team_id, data }) => checked(
  `/team/${team_id}`, { method: "PUT", body: data }, bodyOr("message", "Team settings could not be updated"),
));

export const saveTeamOnboarding = changed(({ team_id, data }) => checked(
  `/team/${team_id}/onboarding`, { method: "PATCH", body: data }, bodyOr("error", "Unable to save team setup"),
));

export const addTeamMember = changed(({ userId, inviteToken }) => (
  answered(`/team/user/${userId}`, { method: "POST", body: { token: inviteToken } })
));

export const discoverBusinessProfile = write(({ team_id, websiteUrl }) => checked(
  team_id ? `/team/${team_id}/onboarding/discover` : "/team/onboarding/discover",
  { method: "POST", body: { websiteUrl } },
  bodyOr("error", "Unable to read this website"),
));

export const updateBusinessProfile = write(({ team_id, data }) => checked(
  `/team/${team_id}/business-profile`, { method: "PUT", body: data }, bodyOr("error", "Unable to save business profile"),
));

export async function getBusinessProfileLogo(teamId) {
  const token = getAuthToken();
  const response = await fetch(`${API_HOST}/team/${teamId}/business-profile/logo`, {
    headers: { "authorization": `Bearer ${token}` },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Unable to load business logo");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to load business logo"));
    reader.readAsDataURL(blob);
  });
}

export const transferOwnership = write(({ team_id, newOwnerId }) => checked(
  `/team/${team_id}/transfer`, { method: "PUT", body: { newOwnerId } }, fixed("Error transferring ownership"),
));

export const generateInviteUrl = write(async ({ team_id, projects, canExport, role, email }) => {
  const data = await answered(`/team/${team_id}/invite`, { method: "POST", body: { projects, canExport, email, role } });
  if (data.sent) return null;
  if (!data.url) {
    throw new Error("Error generating invite url");
  }
  return data.url;
});

export const inviteMembers = write(({ team_id, email, projects, canExport }) => (
  answered(`/team/${team_id}/invite`, { method: "POST", body: { email, projects, canExport } })
));

export const updateTeamRole = write(async ({ team_id, memberId, data }) => {
  const role = await answered(`/team/${team_id}/role`, { method: "PUT", body: { ...data, user_id: memberId } });
  patch(members, (list) => list.map((member) => ({
    ...member,
    TeamRoles: member.TeamRoles.map((teamRole) => (teamRole.id === role.id ? role : teamRole)),
  })));
  return role;
});

export const deleteTeamMember = write(async ({ team_id, memberId }) => {
  const answer = await answered(`/team/${team_id}/member/${memberId}`, { method: "DELETE" });
  patch(members, (list) => list.filter((member) => member.id !== answer.id));
  return answer;
});

export const getApiKeys = write(({ team_id }) => (
  checked(`/team/${team_id}/apikey`, {}, fixed("Error getting api keys"))
));

export const createApiKey = write(({ team_id, key }) => checked(
  `/team/${team_id}/apikey`, { method: "POST", body: key }, bodyOr("error", "The API key could not be created."),
));

export const deleteApiKey = write(({ team_id, keyId }) => (
  answered(`/team/${team_id}/apikey/${keyId}`, { method: "DELETE" })
));

export function saveActiveTeam(team) {
  activate(team);
  window.localStorage.setItem("__cb_active_team", team.id);
}

export const selectTeam = () => ui.active;
export const selectTeams = () => teams.current;
export const selectTeamMembers = () => members.current;
export const selectProjectMembers = (projectId) => members.current.filter((member) => (
  member.TeamRoles.find((tr) => tr?.projects?.length > 0 && tr.projects.includes(parseInt(projectId, 10)) && tr.role !== "teamOwner" && tr.role !== "teamAdmin")
));
