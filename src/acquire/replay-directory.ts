import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseRequestSpec } from '@/core/sources/serpapi-request'
import { createReplaySource, type ReplaySource } from './replay-source'

/**
 * A replay source over a folder of saved responses. Each file is matched to a
 * request by what the response says it was asked (`search_parameters`): the
 * engine, the search text, the page offset and the product id. The store is
 * deliberately not part of the match: the stages check the store each
 * response reports, exactly as they do for a live call.
 */

const KEY_PARAMS = ['q', 'nao', 'product_id'] as const
const NO_OFFSET = '0'

const keyOf = (engine: string, params: Readonly<Record<string, unknown>>): string =>
  [engine, ...KEY_PARAMS.map((name) => String(params[name] ?? (name === 'nao' && engine === 'home_depot' ? NO_OFFSET : '')))].join('|')

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const parseSaved = (name: string, body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    throw new Error(`Saved response ${name} is not JSON`)
  }
}

function indexDirectory(directory: string): ReadonlyMap<string, string> {
  const entries = readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name): [string, string][] => {
      const body = readFileSync(path.join(directory, name), 'utf8')
      const parsed = parseSaved(name, body)
      const asked = isRecord(parsed) ? parsed.search_parameters : undefined
      return isRecord(asked) && typeof asked.engine === 'string' ? [[keyOf(asked.engine, asked), body]] : []
    })
  return new Map(entries)
}

export function createDirectoryReplaySource(directory: string): ReplaySource {
  const saved = indexDirectory(directory)
  return createReplaySource((request) => {
    const { engine, params } = parseRequestSpec(request.url)
    return saved.get(keyOf(engine, params))
  })
}
