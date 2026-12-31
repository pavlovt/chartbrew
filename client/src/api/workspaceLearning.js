import { request } from "../api.rune";

async function workspaceLearningRequest(path) {
  const response = await request(path, { method: "GET" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || "The request could not be completed");
  }
  return body;
}

export function getWorkspaceLearningExport(teamId) {
  return workspaceLearningRequest(`/team/${teamId}/workspace-learning/export`);
}

export function getOrchestratorActionAudit(teamId, limit = 100) {
  return workspaceLearningRequest(`/team/${teamId}/orchestrator-audit?limit=${limit}`);
}

export function getOrchestratorEgressAudit(teamId, limit = 100) {
  return workspaceLearningRequest(`/team/${teamId}/orchestrator-egress-audit?limit=${limit}`);
}
