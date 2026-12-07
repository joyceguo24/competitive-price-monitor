import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { looksLikeBotCheck } from '@/extract/bot-check'
import type { DirectRequest, DirectResponse, DirectSource } from './direct-source'
import { SourceError } from './source'

/**
 * A direct source that answers from saved pages instead of the network. The
 * folder holds a `manifest.json` that names, for each address, the file that
 * answers it and the HTTP status it came with. An address the manifest does
 * not name does not exist. Nothing here can reach a site.
 */

export type DirectReplaySource = DirectSource & Readonly<{ requests: () => readonly string[] }>

const MANIFEST = 'manifest.json'
const HTTP_NOT_FOUND = 404
const REFUSING: readonly number[] = [401, 403, 429]
const GONE: readonly number[] = [404, 410]
const HTTP_OK_FROM = 200
const HTTP_OK_TO = 299
const HTTP_SERVER_ERROR_FROM = 500

/** What a saved status means, as the live source reads it; null for a page that came back. */
function failureOf(status: number): SourceError['code'] | null {
  if (status >= HTTP_OK_FROM && status <= HTTP_OK_TO) return null
  if (REFUSING.includes(status)) return 'refused'
  if (GONE.includes(status)) return 'not_found'
  return status >= HTTP_SERVER_ERROR_FROM ? 'transient' : 'provider_error'
}

const manifestSchema = z.record(z.url(), z.object({ file: z.string().regex(/^[a-z0-9][a-z0-9.-]*$/), status: z.number().int().min(200).max(599) }))

export function createDirectReplaySource(directory: string): DirectReplaySource {
  const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(directory, MANIFEST), 'utf8')))
  const asked: string[] = []
  return Object.freeze({
    requests: () => [...asked],
    fetch: async (request: DirectRequest, signal: AbortSignal): Promise<DirectResponse> => {
      signal.throwIfAborted()
      asked.push(request.url)
      const saved = manifest[request.url]
      if (saved === undefined) throw new SourceError('not_found', 'No saved page for this address', HTTP_NOT_FOUND)
      // A refusal or an error may have been saved without its body.
      const file = path.join(directory, saved.file)
      const body = existsSync(file) ? readFileSync(file, 'utf8') : ''
      if (looksLikeBotCheck(body)) throw new SourceError('refused', 'The saved answer is a bot check', saved.status)
      const code = failureOf(saved.status)
      if (code !== null) throw new SourceError(code, `The saved answer is HTTP ${saved.status}`, saved.status)
      return { body, httpStatus: saved.status, finalUrl: request.url }
    },
  })
}
