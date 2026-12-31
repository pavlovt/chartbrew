import { request } from "../api.rune";

export async function chartRequest(projectId, chartId, suffix = "", method = "GET", data) {
  const options = {
    method,
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
    },
    ...(data ? { body: JSON.stringify(data) } : {}),
  };
  const url = `/project/${projectId}/chart/${chartId}${suffix}`;
  let response;
  try {
    response = await request(url, options);
  } catch (error) {
    // Ended by sign-out: it must not be sent again, without the token.
    if (error.name === "AbortError") throw error;
    try {
      response = await request(url, options);
    } catch {
      throw new Error("Cannot connect to Chartbrew. Check your connection and try again.");
    }
  }
  const result = await response.json().catch(() => ({}));
  if (response.status === 401) throw Object.assign(new Error("Your session expired. Sign in again."), { status: 401 });
  if (!response.ok) throw Object.assign(new Error(result.message || "The chart could not be saved. Try again."), { status: response.status });
  return result;
}
