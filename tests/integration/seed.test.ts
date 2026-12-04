import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DbError } from '@/db/errors'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createProductRepository } from '@/db/repositories/products'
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
    // With Fleet Farm as ours, its own site is added, and still neither Lowe's nor Home Depot.
    seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm' })
    const withFleetFarm = createRetailerRepository(database.db).findAll().flatMap((retailer) => retailer.allowedHosts)
    expect(withFleetFarm.toSorted()).toEqual(['serpapi.com', 'www.fleetfarm.com'])
  })

  it('sets the Lowe\'s store when one is given, and changes nothing when seeded again with the same one', () => {
    seedDatabase(database.db, FIXED_NOW, { lowesStoreNumber: '0432' })
    const retailerRepository = createRetailerRepository(database.db)
    expect(retailerRepository.findBySlug('lowes')?.storeId).toBe('0432')
    expect(retailerRepository.findBySlug('homedepot')?.storeId).toBe('6891')
    const before = dump(database)
    expect(seedDatabase(database.db, FIXED_NOW + 1, { lowesStoreNumber: '0432' })).toEqual({ inserted: 0, updated: 0, unchanged: 14 })
    expect(dump(database)).toEqual(before)
    // The store lives in the environment file: seeding without it takes it away again.
    expect(seedDatabase(database.db, FIXED_NOW + 2)).toMatchObject({ updated: 1 })
    expect(retailerRepository.findBySlug('lowes')?.storeId).toBeNull()
  })

  it('seeds batteries alone when the hand-entered Lowe\'s sheets are ours', () => {
    seedDatabase(database.db, FIXED_NOW)
    const roots = createCategoryRepository(database.db)
      .findAll()
      .filter((category) => category.parentId === null)
    expect(roots.map((root) => root.slug)).toEqual(['batteries'])
    const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot')?.id ?? 0
    expect(createRetailerCategoryRepository(database.db).findByRetailer(homeDepot)).toHaveLength(1)
  })

  describe('with Fleet Farm as ours (decision 21)', () => {
    it('loads Fleet Farm, read from its own site, and the Home Depot store in its market', () => {
      // The 14 rows a Lowe's database has, and three more categories with one sitemap entry and four searches between them.
      expect(seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })).toEqual({ inserted: 24, updated: 0, unchanged: 0 })
      const retailers = createRetailerRepository(database.db)
      expect(retailers.findAll().map((retailer) => retailer.slug)).toEqual(['fleetfarm', 'homedepot'])
      expect(retailers.findBySlug('fleetfarm')).toMatchObject({
        role: 'self',
        acquireMode: 'direct',
        allowedHosts: ['www.fleetfarm.com'],
        storeId: null,
        pacing: { min_delay_ms: 5_000, max_pages_per_query: 250 },
        isActive: true,
      })
      expect(retailers.findBySlug('homedepot')).toMatchObject({ storeId: '4928', storeZip: '54915' })
      const entries = createRetailerCategoryRepository(database.db).findByRetailer(retailers.findBySlug('fleetfarm')?.id ?? 0)
      // One sitemap serves every category: each profile picks its own pages from it.
      expect(entries.map((entry) => entry.entryUrl)).toEqual(Array.from({ length: 4 }, () => 'https://www.fleetfarm.com/sitemap.xml'))
      expect(seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm' })).toEqual({ inserted: 0, updated: 0, unchanged: 24 })
    })

    it('adds trash bags, light bulbs and power tools, each read by its own profile and found by its own searches', () => {
      seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
      const categories = createCategoryRepository(database.db)
      const roots = categories.findAll().filter((category) => category.parentId === null)
      expect(roots.map((root) => [root.slug, root.matchingProfile, root.priority])).toEqual([
        ['batteries', 'batteries', 1],
        ['trash-bags', 'trash_bags', 2],
        ['light-bulbs', 'light_bulbs', 3],
        ['power-tools', 'power_tools', 4],
      ])
      const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot')?.id ?? 0
      const searchesOf = (slug: string): readonly string[] => {
        const id = categories.findBySlug(slug)?.id
        return createRetailerCategoryRepository(database.db)
          .findByRetailer(homeDepot)
          .filter((entry) => entry.categoryId === id)
          .map((entry) => decodeURIComponent(entry.entryUrl.replace('serpapi:home_depot?q=', '')))
      }
      expect(searchesOf('trash-bags')).toEqual(['trash bags'])
      expect(searchesOf('light-bulbs')).toEqual(['led light bulbs'])
      expect(searchesOf('power-tools')).toEqual(['milwaukee m18', 'dewalt 20v max'])
    })


    it('refuses to pin another Home Depot store over prices on file for the first one', () => {
      seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
      const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot')
      const product = createProductRepository(database.db).upsertFromListing(
        { retailerId: homeDepot?.id ?? 0, categoryId: null },
        { externalId: '100', title: 'AA 4 Pack', url: 'https://www.homedepot.com/p/100', brandRaw: null, modelRaw: null, imageUrl: null, rating: null, reviewCount: null },
        FIXED_NOW,
      )
      database.sqlite.prepare("insert into snapshots (retailer_id, kind, url, path, content_hash, byte_size, captured_at, capture_mode) values (?, 'listing', 'x', 'x', 'h', 1, ?, 'api')").run(homeDepot?.id, FIXED_NOW)
      database.sqlite
        .prepare("insert into price_observations (product_id, snapshot_id, extractor_version, observed_at, page_kind, price_cents, price_status, store_id) values (?, 1, 1, ?, 'listing', 499, 'ok', '4928')")
        .run(product.id, FIXED_NOW)
      expect(() => seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm', homeDepotStore: { id: '6891', zip: '10451' } })).toThrow(/holds The Home Depot prices for store 4928/)
      expect(createRetailerRepository(database.db).findBySlug('homedepot')?.storeId).toBe('4928')
      // The same store again is no change, and is fine.
      expect(seedDatabase(database.db, FIXED_NOW + 2, { selfRetailer: 'fleetfarm' })).toMatchObject({ unchanged: 24 })
    })

    it('pins another Home Depot store when one is given', () => {
      seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm', homeDepotStore: { id: '6891', zip: '10451' } })
      expect(createRetailerRepository(database.db).findBySlug('homedepot')).toMatchObject({ storeId: '6891', storeZip: '10451' })
    })

    it('switches off a retailer that was ours and holds no product', () => {
      seedDatabase(database.db, FIXED_NOW)
      // Fleet Farm and its batteries entry, and the three categories it adds with their seven entries.
      expect(seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm' })).toMatchObject({ inserted: 12 })
      const retailers = createRetailerRepository(database.db)
      expect(retailers.findBySlug('lowes')?.isActive).toBe(false)
      expect(retailers.findBySlug('fleetfarm')?.isActive).toBe(true)
    })

    it('refuses to add a second retailer as ours to a database that holds the first one\'s products', () => {
      seedDatabase(database.db, FIXED_NOW)
      const lowes = createRetailerRepository(database.db).findBySlug('lowes')
      createProductRepository(database.db).upsertFromSheet(
        { retailerId: lowes?.id ?? 0, categoryId: null },
        { externalId: 'SIM-1', title: 'AA 4 Pack', url: 'https://example.invalid/1', brandRaw: null, modelRaw: null, upc: null, isSimulated: true },
        FIXED_NOW,
        FIXED_NOW,
      )
      const before = dump(database)
      expect(() => seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm' })).toThrow(DbError)
      expect(() => seedDatabase(database.db, FIXED_NOW + 1, { selfRetailer: 'fleetfarm' })).toThrow(/holds Lowe's prices as ours/)
      expect(dump(database)).toEqual(before)
    })
  })
})
