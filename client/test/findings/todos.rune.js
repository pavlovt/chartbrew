import { $state } from "@re-runes/react";
import { action, api, resource } from "../../src/api.rune";

export const filter = $state({ done: false });

export const todos = resource(() => ({ url: "/todos", query: { done: filter.done } }), { initial: [] });

export const add = action((title) => api.post("/todos", { title }));

// The same list, kept for as long as the page lives (C-24).
export const fresh = resource(() => ({ url: "/todos", query: { done: filter.done } }), { initial: [], staleTime: Infinity });
