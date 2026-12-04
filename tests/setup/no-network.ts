/**
 * No test reaches the network. A source that falls back on the global fetch,
 * because a test forgot to hand it a stand-in, fails here at once instead of
 * calling a data API or a retailer's site.
 */
const refuse = (input: RequestInfo | URL): Promise<Response> =>
  Promise.reject(new Error(`A test tried to reach the network (${String(input).slice(0, 80)}); hand the source a stand-in fetch`))

globalThis.fetch = refuse as typeof fetch
