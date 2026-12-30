import { $effect } from "@re-runes/react";

// Reads `read` as a component would, so a resource fetches and hears writes. Gives the stop.
export const follow = (read) => $effect.root(() => {
  $effect(() => {
    read();
  });
});
