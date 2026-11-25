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
