import { request } from "../api.rune";

export async function mcpOAuthRequest(path, options = {}) {
  const response = await request(`/oauth/${path}`, {
    ...options,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok)
    throw Object.assign(new Error("The request could not be completed."), {
      status: response.status,
    });
  return response.json();
}

export const MCP_PERMISSIONS = {
  "data:read": "Read data",
  "data:refresh": "Refresh data",
  "charts:preview": "Create chart previews",
  "datasets:write": "Create datasets",
  "dashboard-filters:write": "Manage dashboard filters",
};
