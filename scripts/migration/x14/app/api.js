import { createClient } from "torioki";
import { bind } from "torioki/re-runes/react";
import { API_HOST } from "./config/settings";
import { getAuthToken } from "./modules/auth";

export const api = createClient({
  baseURL: API_HOST,
  headers: () => ({ authorization: `Bearer ${getAuthToken()}` }),
});
export const { query, action, resource } = bind(api);
