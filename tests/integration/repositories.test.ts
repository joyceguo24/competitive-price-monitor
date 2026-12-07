import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SEED_STRATEGIES } from '@/config/seed-data'
import { DbError } from '@/db/errors'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository, type RetailerInput } from '@/db/repositories/retailers'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { retailers, strategyConfigs } from '@/db/schema'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const LATER = FIXED_NOW + 60_000

const homeDepot: RetailerInput = {
  slug: 'homedepot',
  name: 'The Home Depot',
  baseUrl: 'https://www.homedepot.com',
  role: 'competitor',
  allowedHosts: ['serpapi.com'],
  storeId: '6891',
  storeZip: '10451',
  acquireMode: 'api',
  pacing: { min_delay_ms: 2000, max_pages_per_query: 10 },
  isActive: true,
}

const category = (slug: string, parentSlug: string | null) => ({
  slug,
  name: slug,
  parentSlug,
  matchingProfile: 'batteries' as const,
  priority: 1,
  isActive: true,
})

let database: TestDatabase

beforeEach(() => {
  database = createTestDatabase()
})

afterEach(() => {
  database.destroy()
})

describe('retailer repository', () => {
  it('inserts, then leaves an identical row untouched, then updates a changed one', () => {
    const repository = createRetailerRepository(database.db)
    const first = repository.upsertBySlug(homeDepot, FIXED_NOW)
    expect(first.outcome).toBe('inserted')
    expect(first.retailer).toMatchObject({ storeId: '6891', allowedHosts: ['serpapi.com'], createdAt: FIXED_NOW })

    const second = repository.upsertBySlug(homeDepot, LATER)
    expect(second.outcome).toBe('unchanged')
    expect(second.retailer.updatedAt).toBe(FIXED_NOW)

    const third = repository.upsertBySlug({ ...homeDepot, storeId: '0915' }, LATER)
    expect(third.outcome).toBe('updated')
    expect(third.retailer).toMatchObject({ id: first.retailer.id, storeId: '0915', createdAt: FIXED_NOW, updatedAt: LATER })
  })

  it('keeps store ids as text so leading zeros survive', () => {
    const repository = createRetailerRepository(database.db)
    repository.upsertBySlug({ ...homeDepot, storeId: '0915' }, FIXED_NOW)
    expect(repository.findBySlug('homedepot')?.storeId).toBe('0915')
  })

  it('finds by id and slug, lists in slug order, and returns null when missing', () => {
    const repository = createRetailerRepository(database.db)
    const { retailer } = repository.upsertBySlug(homeDepot, FIXED_NOW)
    repository.upsertBySlug(
      { ...homeDepot, slug: 'lowes', name: "Lowe's", role: 'self', acquireMode: 'import', pacing: null, allowedHosts: [] },
      FIXED_NOW,
    )
    expect(repository.findById(retailer.id)?.slug).toBe('homedepot')
    expect(repository.findById(9999)).toBeNull()
    expect(repository.findBySlug('nobody')).toBeNull()
    expect(repository.findAll().map((row) => row.slug)).toEqual(['homedepot', 'lowes'])
    expect(repository.findBySlug('lowes')?.pacing).toBeNull()
  })

  it.each([
    ['a slug with spaces', { slug: 'Home Depot' }],
    ['a base URL that is not a URL', { baseUrl: 'homedepot' }],
    ['an unknown acquire mode', { acquireMode: 'browser' }],
    ['a negative delay', { pacing: { min_delay_ms: -1, max_pages_per_query: 10 } }],
    ['a delay so long that one call with its retries would not fit in a job', { pacing: { min_delay_ms: 30_001, max_pages_per_query: 10 } }],
  ])('rejects %s', (_label, override) => {
    const repository = createRetailerRepository(database.db)
    const attempt = () => repository.upsertBySlug({ ...homeDepot, ...override } as RetailerInput, FIXED_NOW)
    expect(attempt).toThrow(DbError)
    expect(repository.findAll()).toEqual([])
  })

  it('fails loudly when a stored JSON column is corrupt', () => {
    const repository = createRetailerRepository(database.db)
    const { retailer } = repository.upsertBySlug(homeDepot, FIXED_NOW)
    database.db.update(retailers).set({ allowedHosts: '{"hosts":"serpapi.com"}' }).where(eq(retailers.id, retailer.id)).run()
    expect(() => repository.findById(retailer.id)).toThrow(/retailers.allowed_hosts/)
    database.db.update(retailers).set({ allowedHosts: 'not json' }).where(eq(retailers.id, retailer.id)).run()
    expect(() => repository.findById(retailer.id)).toThrow(DbError)
  })
})

describe('category repository', () => {
  it('builds a tree and lists children in priority order', () => {
    const repository = createCategoryRepository(database.db)
    const root = repository.upsertBySlug(category('batteries', null), FIXED_NOW)
    repository.upsertBySlug({ ...category('batteries-aaa', 'batteries'), priority: 2 }, FIXED_NOW)
    repository.upsertBySlug(category('batteries-aa', 'batteries'), FIXED_NOW)
    expect(root.outcome).toBe('inserted')
    expect(repository.findChildren(root.category.id).map((row) => row.slug)).toEqual(['batteries-aa', 'batteries-aaa'])
    expect(repository.findAll()).toHaveLength(3)
    expect(repository.findById(root.category.id)?.slug).toBe('batteries')
    expect(repository.findBySlug('missing')).toBeNull()
  })

  it('leaves an identical category untouched and updates a changed one', () => {
    const repository = createCategoryRepository(database.db)
    repository.upsertBySlug(category('batteries', null), FIXED_NOW)
    expect(repository.upsertBySlug(category('batteries', null), LATER)).toMatchObject({
      outcome: 'unchanged',
      category: { updatedAt: FIXED_NOW },
    })
    expect(repository.upsertBySlug({ ...category('batteries', null), name: 'Batteries' }, LATER)).toMatchObject({
      outcome: 'updated',
      category: { name: 'Batteries', updatedAt: LATER },
    })
  })

  it('refuses a parent that does not exist', () => {
    const repository = createCategoryRepository(database.db)
    expect(() => repository.upsertBySlug(category('batteries-aa', 'batteries'), FIXED_NOW)).toThrow(/does not exist/)
  })

  it('refuses a cycle, direct or through descendants', () => {
    const repository = createCategoryRepository(database.db)
    repository.upsertBySlug(category('a', null), FIXED_NOW)
    repository.upsertBySlug(category('b', 'a'), FIXED_NOW)
    repository.upsertBySlug(category('c', 'b'), FIXED_NOW)
    const cycle = (slug: string, parentSlug: string) => () => repository.upsertBySlug(category(slug, parentSlug), LATER)
    expect(cycle('a', 'a')).toThrow(/own ancestor/)
    expect(cycle('a', 'c')).toThrow(/own ancestor/)
    expect(repository.findBySlug('a')?.parentId).toBeNull()
  })

  it('rejects invalid input', () => {
    const repository = createCategoryRepository(database.db)
    expect(() => repository.upsertBySlug({ ...category('batteries', null), priority: -1 }, FIXED_NOW)).toThrow(DbError)
  })
})

describe('retailer category repository', () => {
  it('allows several entries per category and is idempotent per entry', () => {
    const retailer = createRetailerRepository(database.db).upsertBySlug(homeDepot, FIXED_NOW).retailer
    const specialty = createCategoryRepository(database.db).upsertBySlug(category('specialty', null), FIXED_NOW).category
    const repository = createRetailerCategoryRepository(database.db)
    const entry = (query: string, label = query) => ({
      retailerId: retailer.id,
      categoryId: specialty.id,
      entryUrl: `serpapi:home_depot?q=${query}`,
      label,
      isActive: true,
    })
    expect(repository.upsert(entry('CR123A')).outcome).toBe('inserted')
    expect(repository.upsert(entry('23A')).outcome).toBe('inserted')
    expect(repository.upsert(entry('23A')).outcome).toBe('unchanged')
    expect(repository.upsert(entry('23A', 'Search: 23A')).outcome).toBe('updated')
    expect(repository.findByRetailer(retailer.id).map((row) => row.label)).toEqual(['CR123A', 'Search: 23A'])
  })

  it('rejects an entry for a retailer that does not exist', () => {
    const repository = createRetailerCategoryRepository(database.db)
    const attempt = () => repository.upsert({ retailerId: 1, categoryId: 1, entryUrl: 'x', label: 'x', isActive: true })
    expect(attempt).toThrow(/FOREIGN KEY constraint failed/)
    expect(() => repository.upsert({ retailerId: 0, categoryId: 1, entryUrl: '', label: 'x', isActive: true })).toThrow(DbError)
  })
})

describe('strategy config repository', () => {
  const [match, beat] = SEED_STRATEGIES

  it('keeps one active version per name and retires the old one on change', () => {
    const repository = createStrategyConfigRepository(database.db)
    const first = repository.ensureVersion(match, FIXED_NOW)
    expect(first.outcome).toBe('inserted')
    expect(repository.ensureVersion(match, LATER).outcome).toBe('unchanged')

    const stricter = { ...match, params: { ...match.params, floor_margin_bps: 2000 } }
    const second = repository.ensureVersion(stricter, LATER)
    expect(second.outcome).toBe('inserted')
    expect(second.config.id).not.toBe(first.config.id)
    expect(repository.findActive().map((row) => row.params.floor_margin_bps)).toEqual([2000])
    expect(database.db.select().from(strategyConfigs).all()).toHaveLength(2)
  })

  it('reads a version stored before a setting existed with that setting off, and writes the seeded one over it', () => {
    const repository = createStrategyConfigRepository(database.db)
    // As every version was stored before the hold on a price in doubt existed: without the key.
    const stored = Object.fromEntries(Object.entries(match.params).filter(([key]) => key !== 'hold_price_in_doubt'))
    const old = database.db
      .insert(strategyConfigs)
      .values({ categoryId: null, name: match.name, strategyType: match.strategyType, params: JSON.stringify(stored), isActive: true, createdAt: FIXED_NOW })
      .returning({ id: strategyConfigs.id })
      .get()
    expect(repository.findActive().map((row) => [row.id, row.params.hold_price_in_doubt])).toEqual([[old.id, false]])

    const seeded = repository.ensureVersion(match, LATER)

    expect(seeded.outcome).toBe('inserted')
    expect(repository.findActive().map((row) => [row.id, row.params.hold_price_in_doubt])).toEqual([[seeded.config.id, true]])
    // The retired version still reads as what its recommendations were priced under.
    expect(repository.findByIds([old.id]).map((row) => [row.isActive, row.params.hold_price_in_doubt, row.params.floor_margin_bps])).toEqual([[false, false, match.params.floor_margin_bps]])
    expect(repository.ensureVersion(match, LATER).outcome).toBe('unchanged')
  })

  it('runs several strategies side by side', () => {
    const repository = createStrategyConfigRepository(database.db)
    repository.ensureVersion(match, FIXED_NOW)
    repository.ensureVersion(beat, FIXED_NOW)
    expect(repository.findActive().map((row) => [row.name, row.strategyType, row.params.beat_bps])).toEqual([
      ['Match', 'match', 0],
      ['Beat by 5%', 'beat_pct', 500],
    ])
  })

  it('scopes a version to its category', () => {
    const repository = createStrategyConfigRepository(database.db)
    const batteries = createCategoryRepository(database.db).upsertBySlug(category('batteries', null), FIXED_NOW).category
    repository.ensureVersion(match, FIXED_NOW)
    expect(repository.ensureVersion({ ...match, categoryId: batteries.id }, FIXED_NOW).outcome).toBe('inserted')
    expect(repository.ensureVersion({ ...match, categoryId: batteries.id }, LATER).outcome).toBe('unchanged')
    expect(repository.findActive()).toHaveLength(2)
  })

  it.each([
    ['a floor of 100%', { floor_margin_bps: 10_000 }],
    ['an inverted pack-ratio range', { pack_ratio_bps: { min: 20_000, max: 5_000 } }],
    ['repeated endings', { allowed_endings: [99, 99] }],
    ['no eligible match types', { eligible_match_types: [] }],
  ])('rejects %s', (_label, override) => {
    const repository = createStrategyConfigRepository(database.db)
    const attempt = () => repository.ensureVersion({ ...match, params: { ...match.params, ...override } }, FIXED_NOW)
    expect(attempt).toThrow(DbError)
    expect(repository.findActive()).toEqual([])
  })
})
