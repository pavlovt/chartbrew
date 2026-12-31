export const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// A JSON answer whose body comes a moment after its status, as over a network. With `Response.json()`
// a test does not see the request that a write makes a resource send before the write has its answer.
export const json = (data, init = {}) => new Response(new ReadableStream({
  async start(controller) {
    await wait(2);
    controller.enqueue(new TextEncoder().encode(JSON.stringify(data)));
    controller.close();
  },
}), { ...init, headers: { "content-type": "application/json" } });
