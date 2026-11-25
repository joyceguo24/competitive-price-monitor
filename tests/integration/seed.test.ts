import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const SEEDED_TABLES = ['retailers', 'categories', 'retailer_categories', 'strategy_configs'] as const

const dump = (database: TestDatabase) =>
  Object.fromEntries(
    SEEDED_TABLES.map((table) => [table, database.sqlite.prepare(`select * from ${table} order by id`).all()]),
  )

describe('seedDatabase', () => {
  let database: TestDatabase

  beforeEach(() => {
    database = createTestDatabase()
  })

  afterEach(() => {
    database.destroy()
  })

  it('loads two retailers, the batteries tree, the entries and two strategies', () => {
    const summary = seedDatabase(database.db, FIXED_NOW)
    expect(summary).toEqual({ inserted: 14, updated: 0, unchanged: 0 })

    const retailerRepository = createRetailerRepository(database.db)
    const lowes = retailerRepository.findBySlug('lowes')
    const homeDepot = retailerRepository.findBySlug('homedepot')
    expect(lowes).toMatchObject({ role: 'self', acquireMode: 'import', allowedHosts: [], storeId: null })
    expect(homeDepot).toMatchObject({
      role: 'competitor',
      acquireMode: 'api',
      allowedHosts: ['serpapi.com'],
      storeId: '6891',
      storeZip: '10451',
    })

    const categoryRepository = createCategoryRepository(database.db)
    const batteries = categoryRepository.findBySlug('batteries')
    expect(batteries?.parentId).toBeNull()
    expect(categoryRepository.findChildren(batteries?.id ?? 0).map((row) => row.name)).toEqual([
      'AA',
      'AAA',
      'C',
      'D',
      '9V',
      'Coin and button',
      'Specialty',
    ])

    const entryRepository = createRetailerCategoryRepository(database.db)
    expect(entryRepository.findByRetailer(lowes?.id ?? 0)).toHaveLength(1)
    const homeDepotEntries = entryRepository.findByRetailer(homeDepot?.id ?? 0)
    // One search for the whole category: Home Depot's filter tokens do not narrow an API search.
    expect(homeDepotEntries.map((entry) => entry.entryUrl)).toEqual(['serpapi:home_depot?q=batteries'])

    expect(createStrategyConfigRepository(database.db).findActive().map((row) => row.name)).toEqual([
      'Match',
      'Beat by 5%',
    ])
  })

  it('changes nothing when run a second time, including timestamps', () => {
    seedDatabase(database.db, FIXED_NOW)
    const before = dump(database)
    const summary = seedDatabase(database.db, FIXED_NOW + 86_400_000)
    expect(summary).toEqual({ inserted: 0, updated: 0, unchanged: 14 })
    expect(dump(database)).toEqual(before)
  })

  it('never lets our own code call either retailer site', () => {
    seedDatabase(database.db, FIXED_NOW)
    const hosts = createRetailerRepository(database.db)
      .findAll()
      .flatMap((retailer) => retailer.allowedHosts)
    expect(hosts).toEqual(['serpapi.com'])
  })
})
