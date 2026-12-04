import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readPipelinePage } from '@/app/_pipeline/pipeline-page'
import { loadComparePage, shownProfile } from '@/app/compare/load'
import { parseCompareView, type RawSearchParams } from '@/app/compare/search-params'
import { loadMatchesPage } from '@/app/matches/load'
import { parseMatchFilters } from '@/app/matches/search-params'
import { loadProductsPage } from '@/app/products/load'
import { parseProductView } from '@/app/products/search-params'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createProductRepository, type Product } from '@/db/repositories/products'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { startRun } from '@/db/run-control'
import { matches, pipelineRuns } from '@/db/schema'
import { seedDatabase } from '@/db/seed'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'
import { createPricingBench, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

/** What each page that shows one root category at a time reads for an address: the category, and what it holds. */

describe('the Pipeline, Products and Matches pages of a category', () => {
  let database: TestDatabase
  let planted = 0
  const db = () => database.db
  const categoryId = (slug: string): number => createCategoryRepository(db()).findBySlug(slug)?.id ?? 0

  /** A product as a run of the category would file it. */
  const plant = (retailer: string, category: string, brand: string): Product => {
    planted += 1
    const externalId = String(600_000 + planted)
    const retailerId = createRetailerRepository(db()).findBySlug(retailer)?.id ?? 0
    return createProductRepository(db()).upsertFromListing(
      { retailerId, categoryId: categoryId(category) },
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

  it('Pipeline: shows the category the address names, or the default one, and the first root when every one is switched off', () => {
    expect(readPipelinePage(db(), undefined, FIXED_NOW)).toMatchObject({ status: { category: { slug: 'batteries' } }, scope: { current: { slug: 'batteries' }, param: undefined } })
    expect(readPipelinePage(db(), undefined, FIXED_NOW)?.scope.categories.map((root) => root.slug)).toEqual(['batteries', 'trash-bags', 'light-bulbs', 'power-tools'])
    expect(readPipelinePage(db(), 'trash-bags', FIXED_NOW)).toMatchObject({ status: { category: { slug: 'trash-bags', name: 'Trash bags' } }, scope: { param: 'trash-bags' } })
    expect(readPipelinePage(db(), 'no-such', FIXED_NOW)?.status.category.slug).toBe('batteries')

    const categories = createCategoryRepository(db())
    for (const slug of ['batteries', 'trash-bags', 'light-bulbs', 'power-tools']) categories.setActive(categoryId(slug), false, FIXED_NOW)
    expect(readPipelinePage(db(), 'trash-bags', FIXED_NOW)).toMatchObject({ status: { category: { slug: 'batteries', isActive: false } }, scope: { categories: [], current: null, param: undefined } })
  })

  it('Products: lists the category the address names, and the category of a product it opens', () => {
    const battery = plant('fleetfarm', 'batteries', 'Energizer')
    const bags = plant('fleetfarm', 'trash-bags', 'Glad')
    const page = (raw: RawSearchParams) => loadProductsPage(db(), parseProductView(raw))

    expect(page({})).toMatchObject({ shown: {}, scope: { current: { slug: 'batteries' } }, list: { collected: 1, rows: [{ id: battery.id }] } })
    expect(page({ category: 'trash-bags', brand: 'Glad' })).toMatchObject({ shown: { category: 'trash-bags', brand: 'Glad' }, list: { collected: 1, matching: 1, rows: [{ id: bags.id }] } })
    expect(page({ category: 'no-such' }).scope.current?.slug).toBe('batteries')
    // A product an address opens is shown in its own category, whatever the address says.
    expect(page({ product: String(bags.id) })).toMatchObject({ shown: { category: 'trash-bags' }, open: { id: bags.id }, list: { rows: [{ id: bags.id }] } })
    expect(page({ category: 'light-bulbs', product: String(battery.id) })).toMatchObject({ shown: {}, scope: { current: { slug: 'batteries' } }, open: { id: battery.id } })
  })

  it('Matches: counts and lists the category the address names, and the category of a pair or product it names', () => {
    const ourBags = plant('fleetfarm', 'trash-bags', 'Glad')
    const theirBags = plant('homedepot', 'trash-bags', 'Glad')
    const bagPair = pair(ourBags, theirBags)
    const cellPair = pair(plant('fleetfarm', 'batteries', 'Energizer'), plant('homedepot', 'batteries', 'Energizer'))
    const page = (raw: RawSearchParams) => loadMatchesPage(db(), parseMatchFilters(raw))

    expect(page({ view: 'all' })).toMatchObject({ shown: { view: 'all', category: undefined }, list: { counts: { all: 1 }, matching: 1, rows: [{ id: cellPair }] } })
    expect(page({ view: 'all', category: 'trash-bags' })).toMatchObject({ shown: { category: 'trash-bags' }, list: { counts: { all: 1 }, rows: [{ id: bagPair }] } })
    expect(page({ view: 'all', category: 'power-tools' }).list).toMatchObject({ counts: { queue: 0, audit: 0, all: 0 }, matching: 0 })
    expect(page({ view: 'all', match: String(bagPair) })).toMatchObject({ scope: { current: { slug: 'trash-bags' } }, shown: { matchId: bagPair, category: 'trash-bags' }, list: { matching: 1 } })
    expect(page({ product: String(theirBags.id) })).toMatchObject({ shown: { productId: theirBags.id, category: 'trash-bags' } })
  })
})

describe('the Compare page of a category', () => {
  let harness: StageHarness
  let bench: PricingBench
  let batteryRun = 0
  let bagRun = 0
  const page = (raw: RawSearchParams) => loadComparePage(harness.database.db, parseCompareView(raw))

  /** A compared battery run (an AA pair and a coin pair), then a newer compared run of a second root category, trash bags. */
  beforeEach(async () => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
    for (const [title, pack, ours, theirs] of [
      ['Energizer MAX AA Batteries (4-Pack)', 4, 400, 500],
      ['Energizer 2032 Lithium Coin Batteries (2-Pack)', 2, 439, 497],
    ] as const) {
      const our = bench.ours({ title, pack })
      bench.price(our, { cents: ours })
      const their = bench.theirs({ title, pack })
      bench.price(their, { cents: theirs })
      bench.pair(our, their, { confidence: 1 })
    }
    await bench.normalize()
    await bench.compare()
    batteryRun = bench.runId()
    const { db } = harness.database
    createCategoryRepository(db).upsertBySlug({ slug: 'trash-bags', name: 'Trash bags', parentSlug: null, matchingProfile: 'trash_bags', priority: 2, isActive: true }, harness.now())
    bagRun = startRun(db, 'trash-bags', harness.now() + 1).id
    const kpis = db.select({ kpis: pipelineRuns.kpis }).from(pipelineRuns).where(eq(pipelineRuns.id, batteryRun)).get()?.kpis ?? null
    db.update(pipelineRuns).set({ kpis }).where(eq(pipelineRuns.id, bagRun)).run()
  })

  afterEach(() => {
    harness.destroy()
  })

  it('shows the newest compared run of the category the address names, not the newest of all', () => {
    expect(page({})).toMatchObject({ kind: 'compared', run: { id: batteryRun, profile: 'batteries' }, shown: { runId: undefined }, list: { counts: { all: 2 } } })
    expect('category' in (page({}) as { shown: object }).shown).toBe(false)
    expect(page({ category: 'trash-bags' })).toMatchObject({ kind: 'compared', run: { id: bagRun, profile: 'trash_bags' }, shown: { category: 'trash-bags' }, list: { counts: { all: 0 } } })
  })

  it('shows a run the address names, whatever its category, under that run’s category', () => {
    expect(page({ category: 'trash-bags', run: String(batteryRun) })).toMatchObject({ run: { id: batteryRun }, scope: { current: { slug: 'batteries' }, param: undefined }, shown: { runId: batteryRun } })
    expect(page({ run: '999999', category: 'trash-bags' })).toMatchObject({ kind: 'not_compared', scope: { current: { slug: 'trash-bags' }, param: 'trash-bags' } })
  })

  it('keeps a group only when it is one of the run’s profile’s, and narrows the table to it', () => {
    const aa = page({ size: 'AA' })
    expect(aa).toMatchObject({ shown: { size: 'AA' }, list: { counts: { all: 1 } } })
    const bagGroups = page({ category: 'trash-bags' })
    const firstBagGroup = bagGroups.kind === 'compared' ? (bagGroups.groups[0]?.key ?? '') : ''
    // A trash bags group means nothing to a battery run: it is dropped, and the whole table is shown.
    const dropped = page({ size: firstBagGroup })
    expect(dropped).toMatchObject({ list: { counts: { all: 2 } } })
    expect(dropped.kind === 'compared' && 'size' in dropped.shown).toBe(false)
    expect(page({ category: 'trash-bags', size: firstBagGroup })).toMatchObject({ shown: { category: 'trash-bags', size: firstBagGroup }, list: { counts: { all: 0 } } })
  })

  it('reads the profile its description names: the run’s the address names, else the category’s', () => {
    const { db } = harness.database
    expect(shownProfile(db, parseCompareView({}))).toBe('batteries')
    expect(shownProfile(db, parseCompareView({ category: 'trash-bags' }))).toBe('trash_bags')
    expect(shownProfile(db, parseCompareView({ category: 'trash-bags', run: String(batteryRun) }))).toBe('batteries')
  })
})
