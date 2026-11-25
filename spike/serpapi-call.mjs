// P0.0 spike: one SerpApi call per invocation. Throwaway: nothing here ships.
//
// Reads SERPAPI_KEY from the environment (run with: node --env-file=.env ...),
// saves the response under fixtures/serpapi/ with the key redacted, and prints
// nothing that contains the key.
//
// Usage: node --env-file=.env serpapi-call.mjs <name> key=value [key=value ...]

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT_DIR = path.join(HERE, 'fixtures', 'serpapi')
const ENDPOINT = 'https://serpapi.com/search.json'
const ALLOWED_ENGINES = ['home_depot', 'home_depot_product']
const TIMEOUT_MS = 60_000

const say = (line) => process.stdout.write(`${line}\n`)

function parseArgs(argv) {
  const [name, ...pairs] = argv
  if (!name || pairs.length === 0) throw new Error('Usage: serpapi-call.mjs <name> key=value [...]')
  const params = Object.fromEntries(
    pairs.map((pair) => {
      const at = pair.indexOf('=')
      if (at < 1) throw new Error(`Not key=value: ${pair}`)
      return [pair.slice(0, at), pair.slice(at + 1)]
    }),
  )
  if (!ALLOWED_ENGINES.includes(params.engine)) throw new Error('engine must be home_depot or home_depot_product')
  return { name, params }
}

async function main() {
  const apiKey = (process.env.SERPAPI_KEY || '').trim()
  if (!apiKey) throw new Error('SERPAPI_KEY is not set in spike/.env')
  const { name, params } = parseArgs(process.argv.slice(2))

  const query = new URLSearchParams({ ...params, api_key: apiKey })
  const response = await fetch(`${ENDPOINT}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  const raw = await response.text()
  const redacted = raw.split(apiKey).join('REDACTED')

  await mkdir(OUT_DIR, { recursive: true })
  const file = path.join(OUT_DIR, `${name}.json`)
  await writeFile(file, redacted, 'utf8')
  say(`http=${response.status} bytes=${redacted.length} saved=${path.relative(HERE, file)}`)
  if (!response.ok) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`serpapi call failed: ${error.message}\n`)
  process.exitCode = 1
})
