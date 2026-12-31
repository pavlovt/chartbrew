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

const leaving = [];

// What else a rune file does when the user leaves: it empties the source of its resources, so that
// nothing is asked for again, and puts its own state back.
export const onSignOut = (reset) => {
  leaving.push(reset);
};

export function clearVisitor() {
  leaving.forEach((reset) => reset());
  visitor.clear();
  api.invalidate();
}

// A thunk that read. `ask` writes the input where the source of the resource reads it, and the answer is
// asked for again. `run(input)` is what `dispatch(thunk(input))` was: it never rejects, and gives the data,
// or `undefined` after a failure. `unwrap(input)` is what `.unwrap()` made of it: it rejects with the failure.
export const read = (data, ask) => ({
  run(input) {
    ask(input);
    return data.load();
  },
  unwrap(input) {
    ask(input);
    return data.load({ throw: true });
  },
});

// A reducer's patch of a list from the server. `set()` would drop a load that is on its way, and the list
// with it: `update()` leaves it running, and its answer replaces the list, as the one of the thunk did.
export const patch = (data, change) => (data.loading ? data.update(change) : data.set(change(data.current)));

// For the thunks that looked at the answer themselves. `request` gives the `Response`, whatever its status.
export const request = (url, options) => api.fetch(url, { cache: false, invalidates: false, ...options });
// The thunk did not look at the status: the body of a refusal was its answer too.
export const answered = async (url, options) => (await request(url, options)).json();
// The thunk threw its own text for a refusal: `refusal` makes it from the `Response`.
export const checked = async (url, options, refusal) => {
  const response = await request(url, options);
  if (!response.ok) throw new Error(await refusal(response));
  return response.json();
};

// A thunk that wrote: an `action` of torioki, with `pending` and `error`. `run(input)` never rejects, and
// gives the answer, or `undefined` after a failure. `unwrap(input)` rejects with what this run threw:
// `error` of an action is the one of the run that started last, so it cannot tell.
export function write(send) {
  const state = action(async (call) => {
    try {
      return await send(call.input);
    } catch (error) {
      call.failure = { error };
      throw error;
    }
  });
  return {
    get pending() {
      return state.pending;
    },
    get error() {
      return state.error;
    },
    run: (input) => state.run({ input }),
    async unwrap(input) {
      const call = { input };
      const answer = await state.run(call);
      if (call.failure) throw call.failure.error;
      return answer;
    },
  };
}
