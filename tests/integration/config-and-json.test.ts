import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadEnvFiles } from '@/config/load-env-files'
import { DbError } from '@/db/errors'
import { pacingSchema, parseJsonColumn, productAttributesSchema, profileOfStoredAttributes, serializeJsonColumn } from '@/db/json-columns'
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

describe('a product\'s attribute record, by profile', () => {
  const key = (value: string) => ({ value, source: 'title', conflict: null })
  const shared = {
    pack_count: { value: 1, source: 'title', conflict: null },
    brand: { value: 'milwaukee', source: 'structured_data', is_known: true },
    product_line: { value: 'm18_fuel', source: 'title' },
    performance_tier: 'premium',
    capacity_mah: { value: null, source: 'none' },
    is_multi_size: false,
    attribute_conflict: false,
  }
  const tool = { schema_version: 2, profile: 'power_tools', size: key('hammer_drill'), chemistry: key('18_20v'), rechargeable: key('tool_only'), ...shared, details: { brushless: 'yes' } }
  const battery = { schema_version: 1, size: key('AA'), chemistry: key('alkaline'), rechargeable: key('no'), ...shared, product_line: { value: 'max', source: 'title' }, performance_tier: 'standard' }

  it('reads another profile\'s record (version 2) with its own keys and details, and names its profile', () => {
    const stored = parseJsonColumn(productAttributesSchema, serializeJsonColumn(productAttributesSchema, tool, 'products.attributes'), 'products.attributes')
    expect(stored).toEqual(tool)
    expect(profileOfStoredAttributes(stored)).toBe('power_tools')
  })

  it('reads a battery\'s record (version 1) as it always did, as the batteries\' profile', () => {
    const stored = parseJsonColumn(productAttributesSchema, JSON.stringify(battery), 'products.attributes')
    expect(profileOfStoredAttributes(stored)).toBe('batteries')
    expect(profileOfStoredAttributes(null)).toBe('batteries')
  })

  it('keeps a battery record to the battery vocabulary, and another record to a known profile', () => {
    expect(() => serializeJsonColumn(productAttributesSchema, { ...battery, size: key('13_gal') }, 'products.attributes')).toThrow(DbError)
    expect(() => serializeJsonColumn(productAttributesSchema, { ...tool, profile: 'lumber' }, 'products.attributes')).toThrow(DbError)
    expect(() => serializeJsonColumn(productAttributesSchema, { ...tool, details: undefined }, 'products.attributes')).toThrow(DbError)
  })
})

describe('inList', () => {
  it('builds a check for plain identifiers and refuses anything else', () => {
    expect(() => inList(retailers.role, RETAILER_ROLES)).not.toThrow()
    expect(() => inList(retailers.role, ["self'); drop table retailers; --"])).toThrow(/plain identifier/)
  })
})
