import { request } from "../api.rune";

export async function chartCreationRequest(projectId, path = "", body, signal) {
  const response = await request(`/project/${projectId}/${path}`, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal,
  });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.message || "The chart could not be loaded. Try again."), { status: response.status });
  return data;
}
