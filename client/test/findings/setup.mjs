import { loader } from "../rune-loader.mjs";

export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// The rune file of this folder over the real client, with a server that `answer` plays.
export async function setup(answer) {
  globalThis.fetch = async (request) => answer(request);
  const load = loader({
    "./config/settings": { API_HOST: "http://localhost" },
    "./modules/auth": { getAuthToken: () => "test-token" },
  });
  const runes = await load(new URL("./todos.rune.js", import.meta.url));
  const { follow } = await load(new URL("../follow.rune.js", import.meta.url));
  return { follow, ...runes };
}
