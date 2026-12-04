import { setTimeout as delay } from 'node:timers/promises'
import { type Source, SourceError, type SourceRequest, type SourceResponse } from './source'

/**
 * A source that answers from saved responses instead of the network. It
 * drives the tests, and re-running a stage from an archive.
 */

export type ReplayAnswer = string | SourceError

export type ReplaySource = Source &
  Readonly<{
    /** Every request made, in order. */
    requests: () => readonly string[]
  }>

const HTTP_OK = 200

export function createReplaySource(lookup: (request: SourceRequest, timesAsked: number) => ReplayAnswer | undefined): ReplaySource {
  const asked: string[] = []
  return Object.freeze({
    requests: () => [...asked],
    fetch: async (request: SourceRequest, signal: AbortSignal): Promise<SourceResponse> => {
      signal.throwIfAborted()
      asked.push(request.url)
      const answer = lookup(request, asked.filter((url) => url === request.url).length)
      if (answer === undefined) throw new SourceError('not_found', 'No saved response for this request')
      if (answer instanceof SourceError) throw answer
      return { body: answer, httpStatus: HTTP_OK }
    },
  })
}

/**
 * The same source with each answer held back, as an answer from the network
 * is. A wait that is told to stop rejects, as a call that is told to stop does.
 */
export function withDelay<R extends SourceResponse>(source: Readonly<{ fetch: (request: SourceRequest, signal: AbortSignal) => Promise<R> }>, delayMs: number): Readonly<{ fetch: (request: SourceRequest, signal: AbortSignal) => Promise<R> }> {
  if (delayMs <= 0) return source
  return Object.freeze({
    fetch: async (request: SourceRequest, signal: AbortSignal): Promise<R> => {
      await delay(delayMs, undefined, { signal })
      return source.fetch(request, signal)
    },
  })
}
