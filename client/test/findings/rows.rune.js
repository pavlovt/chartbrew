import { createElement } from "react";
import { $state } from "@re-runes/react";

let rows = $state.raw([]);
export const setRows = (next) => {
  rows = next;
};
const selectRows = () => rows;
export function Count() {
  return createElement("p", null, selectRows().length);
}
