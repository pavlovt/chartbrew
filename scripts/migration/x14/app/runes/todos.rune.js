import { $derived, $state } from "@re-runes/react";
import { action, api, resource } from "../api";
import { filter } from "./filter.rune";

export const ui = $state({ selected: null });

export const todos = resource(() => ({ url: "/todos", query: { done: filter.done } }), { initial: [] });

const count = $derived(todos.current.length);
const titles = $derived(todos.current.map((todo) => todo.title).join(", "));

export const view = {
  get count() { return count; },
  get titles() { return titles; },
};

export const add = action(async (title) => {
  const made = await api.post("/todos", { title });
  ui.selected = made.id;
  return made;
});
