import { createClient } from "torioki";
import { bind } from "torioki/re-runes/react";
import { resourceGroup } from "@re-runes/react/reactivity";

import { API_HOST } from "./config/settings";
import { getAuthToken } from "./modules/auth";

// Reads the first part of the body only. torioki leaves out the `content-length` of an answer that it keeps.
const isEmpty = async (response) => {
  const reader = response.clone().body?.getReader();
  if (!reader) return true;
  const { done } = await reader.read();
  reader.cancel().catch(() => {});
  return done;
};

// Ends the requests of a user who leaves: a late answer would sign them in again, or show the next user their data.
let visit = new AbortController();

// `AbortSignal.any` is missing before Safari 17.4, Chrome 116 and Firefox 124. Without it, the listeners
// of a visit are kept until the user leaves.
const either = (...signals) => {
  if (AbortSignal.any) return AbortSignal.any(signals);
  const both = new AbortController();
  signals.forEach((signal) => {
    if (signal.aborted) both.abort(signal.reason);
    else signal.addEventListener("abort", () => both.abort(signal.reason), { once: true });
  });
  return both.signal;
};

export const api = createClient({
  baseURL: API_HOST,
  fetch: (request) => fetch(new Request(request, { signal: either(request.signal, visit.signal) })),
  headers: () => ({ accept: "application/json", authorization: `Bearer ${getAuthToken()}` }),
  // As `response.json()` of the thunks: an answer that is not JSON is a failure, and not the next list (C-16).
  responseType: "json",
  // Nor is an answer with no body, which torioki gives as `undefined` (C-19).
  onResponse: async ({ request, response }) => {
    if (request.method === "GET" && response.ok && await isEmpty(response)) throw new Error("The answer has no body");
  },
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
  visit.abort();
  visit = new AbortController();
  leaving.forEach((reset) => reset());
  visitor.clear();
  api.invalidate();
}

// A thunk that read. `ask` writes the input where the source of the resource reads it, and the answer is
// asked for again. `run(input)` is what `dispatch(thunk(input))` was: it never rejects, and gives the data,
// or `undefined` after a failure. `unwrap(input)` is what `.unwrap()` made of it: it rejects with the failure.
export const read = (data, ask) => {
  // The `load()` that moves to an earlier source shows its kept answer and sends nothing (C-24). The next one does.
  const load = (input, options) => {
    ask(input);
    const first = data.load(options);
    return data.loading ? first : data.load(options);
  };
  return {
    run: (input) => load(input),
    unwrap: (input) => load(input, { throw: true }),
  };
};

// A reducer's patch of a list from the server. `set()` would drop a load that is on its way, and the list
// with it: `update()` leaves it running, and its answer replaces the list, as the one of the thunk did.
// `update()` does nothing while there is no answer for this source yet, and a load that then fails would lose
// the patch (C-18): it is set, and the load that this drops is asked for again.
export const patch = (data, change) => {
  let isKept = false;
  if (data.loading) {
    data.update((list) => {
      isKept = true;
      return change(list);
    });
  }
  if (isKept) return;
  const wasLoading = data.loading;
  data.set(change(data.current));
  if (wasLoading) data.load();
};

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
