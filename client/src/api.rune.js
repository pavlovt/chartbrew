import { createClient } from "torioki";
import { bind } from "torioki/re-runes/react";
import { resourceGroup } from "@re-runes/react/reactivity";

import { API_HOST } from "./config/settings";
import { getAuthToken } from "./modules/auth";

export const api = createClient({
  baseURL: API_HOST,
  headers: () => ({ accept: "application/json", authorization: `Bearer ${getAuthToken()}` }),
});

export const { query, action, stream, resource } = bind(api);

// Every resource with data of the signed-in user names this group, so that sign-out empties it.
export const visitor = resourceGroup("visitor");

export function clearVisitor() {
  visitor.clear();
  api.invalidate();
}
