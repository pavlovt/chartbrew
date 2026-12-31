import { $state } from "@re-runes/react";

let rows = $state.raw([]);
let tick = $state(0);
export const selectRows = () => rows;
export const selectTick = () => tick;
export const setRows = (next) => { rows = next; };
export const again = () => { tick += 1; };
