import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createProductRepository, type ProductScope } from '@/db/repositories/products'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { products } from '@/db/schema'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

/**
 * Which category a product listed again belongs to (4 December 2026): the one
 * that first collected it, unless that category set it aside. A tool battery
 * found by the battery search belongs with power tools once their search finds it.
 */
describe('a product listed by another category', () => {
  let database: TestDatabase
  let batteries: ProductScope
  let tools: ProductScope

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
    const categories = createCategoryRepository(database.db)
    const retailerId = createRetailerRepository(database.db).findBySlug('homedepot')?.id ?? 0
    batteries = { retailerId, categoryId: categories.findBySlug('batteries')?.id ?? null }
    tools = { retailerId, categoryId: categories.findBySlug('power-tools')?.id ?? null }
  })
  afterEach(() => database.destroy())

  const LISTING = {
    externalId: '310110046',
    title: 'M18 18V Lithium-Ion XC 5.0Ah Battery Pack',
    url: 'https://www.homedepot.com/p/310110046',
    brandRaw: 'Milwaukee',
    modelRaw: '48-11-1850',
    imageUrl: null,
    rating: null,
    reviewCount: null,
  }

  const list = (scope: ProductScope, seenAt: number) => createProductRepository(database.db).upsertFromListing(scope, LISTING, seenAt)
  const setScope = (id: number, inScope: boolean) => database.db.update(products).set({ inScope }).where(eq(products.id, id)).run()

  it('moves a product its category set aside to the category listing it now', () => {
    const first = list(batteries, FIXED_NOW)
    setScope(first.id, false)
    expect(list(tools, FIXED_NOW + 1).categoryId).toBe(tools.categoryId)
  })

  it('keeps a product its category compares, or has not read yet', () => {
    const first = list(batteries, FIXED_NOW)
    expect(list(tools, FIXED_NOW + 1).categoryId).toBe(batteries.categoryId)
    setScope(first.id, true)
    expect(list(tools, FIXED_NOW + 2).categoryId).toBe(batteries.categoryId)
  })
})
