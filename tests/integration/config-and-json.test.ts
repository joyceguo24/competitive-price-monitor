import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadEnvFiles } from '@/config/load-env-files'
import { DbError } from '@/db/errors'
import { pacingSchema, parseJsonColumn, serializeJsonColumn } from '@/db/json-columns'
import { inList, RETAILER_ROLES } from '@/db/schema'
import { retailers } from '@/db/schema/catalog'

describe('loadEnvFiles', () => {
  const VARIABLE = 'PRICING_AGENT_TEST_VARIABLE'
  const directories: string[] = []

  afterEach(() => {
    delete process.env[VARIABLE]
    directories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true }))
  })

  const makeDirectory = () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-env-'))
    directories.push(directory)
    return directory
  }

  it('loads .env.local before .env and reports what it loaded', () => {
    const directory = makeDirectory()
    writeFileSync(path.join(directory, '.env.local'), `${VARIABLE}=local\n`)
    writeFileSync(path.join(directory, '.env'), `${VARIABLE}=shared\n`)
    const loaded = loadEnvFiles(directory)
    expect(loaded.map((file) => path.basename(file))).toEqual(['.env.local', '.env'])
    expect(process.env[VARIABLE]).toBe('local')
  })

  it('never overrides a variable already set in the shell', () => {
    const directory = makeDirectory()
    writeFileSync(path.join(directory, '.env.local'), `${VARIABLE}=from-file\n`)
    process.env[VARIABLE] = 'from-shell'
    loadEnvFiles(directory)
    expect(process.env[VARIABLE]).toBe('from-shell')
  })

  it('does nothing when no file exists', () => {
    expect(loadEnvFiles(makeDirectory())).toEqual([])
  })
})

describe('JSON columns', () => {
  const pacing = { schema_version: 1, min_delay_ms: 2000, max_pages_per_query: 10 }

  it('round-trips a valid value', () => {
    const text = serializeJsonColumn(pacingSchema, pacing, 'retailers.pacing')
    expect(parseJsonColumn(pacingSchema, text, 'retailers.pacing')).toEqual(pacing)
  })

  it('refuses to write a value that does not match the schema', () => {
    const attempt = () => serializeJsonColumn(pacingSchema, { ...pacing, schema_version: 2 }, 'retailers.pacing')
    expect(attempt).toThrow(DbError)
  })

  it('refuses to read a value that does not match the schema', () => {
    expect(() => parseJsonColumn(pacingSchema, '{"schema_version":1}', 'retailers.pacing')).toThrow(/retailers.pacing/)
  })
})

describe('inList', () => {
  it('builds a check for plain identifiers and refuses anything else', () => {
    expect(() => inList(retailers.role, RETAILER_ROLES)).not.toThrow()
    expect(() => inList(retailers.role, ["self'); drop table retailers; --"])).toThrow(/plain identifier/)
  })
})
