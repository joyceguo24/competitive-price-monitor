import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { rootIdOf, rootIdOfPair, rootIdOfProduct } from '@/db/queries/category-scope'
import { findDefaultCategorySlug, loadPipelineStatus } from '@/db/queries/pipeline-status'
import { loadProductList } from '@/db/queries/product-list'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createProductRepository, type Product } from '@/db/repositories/products'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { startRun } from '@/db/run-control'
import { matches, products } from '@/db/schema'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const HISTORY = 10
const LIMIT = 100

/**
 * Fleet Farm's database holds four root categories: batteries (with a child
 * category a size), trash bags, light bulbs and power tools. Each page shows
 * one at a time, by the products a run filed under it.
 */
describe('scoping to a root category', () => {
  let database: TestDatabase
  let planted = 0
  const db = () => database.db
  const categoryId = (slug: string): number => createCategoryRepository(db()).findBySlug(slug)?.id ?? 0
  const retailerId = (slug: string): number => createRetailerRepository(db()).findBySlug(slug)?.id ?? 0

  /** A product as a run of the category would file it. */
  const plant = (retailer: string, category: string | null, brand: string): Product => {
    planted += 1
    const externalId = String(500_000 + planted)
    return createProductRepository(db()).upsertFromListing(
      { retailerId: retailerId(retailer), categoryId: category === null ? null : categoryId(category) },
      { externalId, title: `${brand} product ${externalId}`, url: `https://example.invalid/p/${externalId}`, brandRaw: brand, modelRaw: null, imageUrl: null, rating: null, reviewCount: null },
      FIXED_NOW,
    )
  }

  const pair = (source: Product, target: Product): number =>
    db()
      .insert(matches)
      .values({ sourceProductId: source.id, targetProductId: target.id, matchType: 'exact', confidence: 0.95, method: 'attributes', evidence: '{}', algorithmVersion: 1, status: 'auto_accepted', createdAt: FIXED_NOW, updatedAt: FIXED_NOW })
      .returning({ id: matches.id })
      .get().id

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
    planted = 0
  })

  afterEach(() => {
    database.destroy()
  })

  describe('the product list', () => {
    const listedIds = (category: string | undefined): readonly string[] =>
      loadProductList(db(), { scope: 'all', ...(category === undefined ? {} : { categoryId: categoryId(category) }) }, LIMIT)
        .rows.map((row) => row.externalId)
        .toSorted()

    it('lists only the products of the root category, below it included, with its own counts and brands', () => {
      const battery = plant('fleetfarm', 'batteries', 'Energizer')
      const aa = plant('homedepot', 'batteries-aa', 'Duracell')
      const bags = plant('fleetfarm', 'trash-bags', 'Glad')

      expect(listedIds('batteries')).toEqual([battery.externalId, aa.externalId])
      expect(listedIds('trash-bags')).toEqual([bags.externalId])
      expect(listedIds('light-bulbs')).toEqual([])
      const batteries = loadProductList(db(), { categoryId: categoryId('batteries') }, LIMIT)
      expect(batteries).toMatchObject({ collected: 2, matching: 2, brands: ['Duracell', 'Energizer'] })
      // Every retailer is offered as a filter, whichever category is shown.
      expect(batteries.retailers).toHaveLength(2)
      expect(loadProductList(db(), { categoryId: categoryId('trash-bags'), brand: 'Energizer' }, LIMIT)).toMatchObject({ collected: 1, matching: 0, brands: ['Glad'] })
      // With no category named, the list is every product, as it was before there were several.
      expect(listedIds(undefined)).toHaveLength(3)
    })

    it('leaves out the products of a category switched off below the root, and every product with no category', () => {
      plant('fleetfarm', 'batteries', 'Energizer')
      plant('homedepot', 'batteries-aa', 'Duracell')
      plant('homedepot', null, 'Rayovac')
      const categories = createCategoryRepository(db())
      categories.setActive(categoryId('batteries-aa'), false, FIXED_NOW)

      expect(loadProductList(db(), { categoryId: categoryId('batteries') }, LIMIT)).toMatchObject({ collected: 1, brands: ['Energizer'] })
      // The root's own products stay listed while the root is switched off: a run filed them there.
      categories.setActive(categoryId('batteries'), false, FIXED_NOW)
      expect(loadProductList(db(), { categoryId: categoryId('batteries') }, LIMIT).collected).toBe(1)
    })

    it('names the profile that read each row, and keeps another profile’s size and reason as its own', () => {
      const bags = plant('fleetfarm', 'trash-bags', 'Glad')
      const attributes = JSON.stringify({ schema_version: 2, profile: 'trash_bags', size: { value: '13_gal', source: 'title', conflict: null } })
      db().update(products).set({ attributes, inScope: false, scopeReason: 'not_a_bag', packCount: 40 }).where(eq(products.id, bags.id)).run()
      const battery = plant('fleetfarm', 'batteries', 'Energizer')
      db().update(products).set({ inScope: false, scopeReason: 'not_a_bag' }).where(eq(products.id, battery.id)).run()

      const rows = loadProductList(db(), { scope: 'all' }, LIMIT).rows
      expect(rows.find((row) => row.id === bags.id)).toMatchObject({ profile: 'trash_bags', scope: { inScope: false, reason: 'not_a_bag', size: '13_gal', packCount: 40 } })
      // A battery's record is trusted only with the reasons and sizes batteries know.
      expect(rows.find((row) => row.id === battery.id)).toMatchObject({ profile: 'batteries', scope: { inScope: false, reason: null, size: 'unknown' } })
    })
  })

  describe('the root of what an address names', () => {
    it('climbs from a category, a product or a pair to its root category', () => {
      const ours = plant('fleetfarm', 'batteries-aa', 'Energizer')
      const theirs = plant('homedepot', 'batteries', 'Energizer')
      const stray = plant('homedepot', null, 'Rayovac')
      const matchId = pair(ours, theirs)
      const batteries = categoryId('batteries')

      expect(rootIdOf(db(), categoryId('batteries-aa'))).toBe(batteries)
      expect(rootIdOf(db(), batteries)).toBe(batteries)
      expect(rootIdOf(db(), categoryId('trash-bags'))).toBe(categoryId('trash-bags'))
      expect(rootIdOf(db(), null)).toBeNull()
      expect(rootIdOf(db(), 99_999)).toBeNull()
      expect(rootIdOfProduct(db(), ours.id)).toBe(batteries)
      expect(rootIdOfProduct(db(), stray.id)).toBeNull()
      expect(rootIdOfProduct(db(), 99_999)).toBeNull()
      // A pair belongs where our product in it does.
      expect(rootIdOfPair(db(), matchId)).toBe(batteries)
      expect(rootIdOfPair(db(), 99_999)).toBeNull()
    })
  })

  describe('the Pipeline page', () => {
    it('keeps each root category’s run history to itself, and names the category by its id', () => {
      const batteries = startRun(db(), 'batteries', FIXED_NOW).id
      const bags = startRun(db(), 'trash-bags', FIXED_NOW + 1).id

      const batteryStatus = loadPipelineStatus(db(), 'batteries', FIXED_NOW + 2, HISTORY)
      expect(batteryStatus).toMatchObject({ category: { id: categoryId('batteries'), slug: 'batteries' }, run: { id: batteries } })
      expect(batteryStatus?.history.map((run) => run.id)).toEqual([batteries])
      expect(loadPipelineStatus(db(), 'trash-bags', FIXED_NOW + 2, HISTORY)?.history.map((run) => run.id)).toEqual([bags])
      expect(loadPipelineStatus(db(), 'light-bulbs', FIXED_NOW + 2, HISTORY)).toMatchObject({ run: null, history: [] })
    })

    it('shows by default the first root switched on, by priority then id, and the first of all when none is', () => {
      const categories = createCategoryRepository(db())
      expect(findDefaultCategorySlug(db())).toBe('batteries')
      categories.setPriority(categoryId('light-bulbs'), 0, FIXED_NOW)
      expect(findDefaultCategorySlug(db())).toBe('light-bulbs')
      // A tie is settled by the order the categories were made in, not by name.
      categories.setPriority(categoryId('trash-bags'), 0, FIXED_NOW)
      expect(findDefaultCategorySlug(db())).toBe('trash-bags')
      categories.setActive(categoryId('trash-bags'), false, FIXED_NOW)
      expect(findDefaultCategorySlug(db())).toBe('light-bulbs')
      for (const slug of ['batteries', 'light-bulbs', 'power-tools']) categories.setActive(categoryId(slug), false, FIXED_NOW)
      expect(findDefaultCategorySlug(db())).toBe('trash-bags')
    })
  })
})
