import { $state } from "@re-runes/react";
import { action, api, resource } from "../../src/api.rune";

export const filter = $state({ done: false });

export const todos = resource(() => ({ url: "/todos", query: { done: filter.done } }), { initial: [] });

export const add = action((title) => api.post("/todos", { title }));
