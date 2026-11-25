import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadCategoryOverview } from '@/db/queries/category-overview'
import { createCategoryRepository } from '@/db/repositories/categories'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

describe('loadCategoryOverview', () => {
  let database: TestDatabase

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
  })

  afterEach(() => {
    database.destroy()
  })

  it('lists the tree parents first, with depth, and both retailers', () => {
    const overview = loadCategoryOverview(database.db)
    expect(overview.categories.map((row) => [row.name, row.depth])).toEqual([
      ['Batteries', 0],
      ['AA', 1],
      ['AAA', 1],
      ['C', 1],
      ['D', 1],
      ['9V', 1],
      ['Coin and button', 1],
      ['Specialty', 1],
    ])
    expect(overview.retailers.map((retailer) => retailer.role)).toEqual(['self', 'competitor'])
    const lowes = overview.retailers.find((retailer) => retailer.role === 'self')
    const homeDepot = overview.retailers.find((retailer) => retailer.role === 'competitor')
    expect(lowes).toMatchObject({ name: "Lowe's", acquireMode: 'import', storeId: null, isActive: true })
    expect(homeDepot).toMatchObject({ name: 'The Home Depot', acquireMode: 'api', storeId: '6891' })
  })

  it('counts active entry points per retailer and category', () => {
    const before = loadCategoryOverview(database.db)
    const total = (overview: typeof before) =>
      overview.categories.reduce((sum, row) => sum + row.entryCounts.reduce((a, b) => a + b, 0), 0)
    expect(before.categories.every((row) => row.entryCounts.length === before.retailers.length)).toBe(true)
    expect(total(before)).toBe(11)
    database.sqlite.prepare('update retailer_categories set is_active = 0 where id = 1').run()
    expect(total(loadCategoryOverview(database.db))).toBe(10)
  })

  it('follows a priority change and keeps children under their parent', () => {
    const categories = createCategoryRepository(database.db)
    categories.setPriority(categories.findBySlug('batteries-specialty')?.id ?? 0, 0, FIXED_NOW)
    const names = loadCategoryOverview(database.db).categories.map((row) => row.name)
    expect(names.slice(0, 3)).toEqual(['Batteries', 'Specialty', 'AA'])
  })
})
