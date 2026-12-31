import { request } from "../../api.rune";

export async function reportAppearanceRequest(path, method = "GET", data) {
  const response = await request(path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(data === undefined ? {} : { body: JSON.stringify(data) }),
  });
  const result = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(result.message || "The theme could not be saved. Try again."), { status: response.status });
  }
  return result;
}
