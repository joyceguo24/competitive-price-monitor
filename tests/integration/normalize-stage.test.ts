import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import { normalizeProduct } from '@/core/normalize/normalize'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import { parseJsonColumn, productAttributesSchema } from '@/db/json-columns'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createProductRepository, type Product } from '@/db/repositories/products'
import type { Retailer } from '@/db/repositories/retailers'
import { products } from '@/db/schema'
import { createLogger } from '@/lib/logger'
import { StageInterrupt } from '@/pipeline/stage'
import type { CategoryNormalized } from '@/core/profiles/types'
import { startRun } from '@/db/run-control'
import { createNormalizeStage, type NormalizeDeps, type Normalizer } from '@/pipeline/stages/normalize'
import { createStageHarness, type StageHarness } from './stage-helpers'

const SPEC = { 'Battery Size': 'AA', 'Number in Package': '36', 'Cell Type': 'Alkaline' }

describe('normalize stage', () => {
  let harness: StageHarness
  let categoryId: number
  let logged: Record<string, unknown>[]

  beforeEach(() => {
    harness = createStageHarness()
    categoryId = createCategoryRepository(harness.database.db).findBySlug('batteries')?.id ?? 0
    logged = []
  })
  afterEach(() => harness.destroy())

  const deps = (overrides: Partial<NormalizeDeps> = {}): NormalizeDeps => ({
    db: harness.database.db,
    version: NORMALIZER_VERSION,
    normalize: normalizeProduct,
    writeBatchSize: DEFAULTS.normalize.writeBatchSize,
    minCompleteBps: DEFAULTS.normalize.minCompleteBps,
    reportLimit: DEFAULTS.normalize.reportLimit,
    now: harness.now,
    log: createLogger((line) => void logged.push(JSON.parse(line) as Record<string, unknown>)),
    ...overrides,
  })

  const plant = (externalId: string, title: string, brandRaw: string | null = 'Energizer', retailer: Retailer = harness.homeDepot): Product =>
    createProductRepository(harness.database.db).upsertFromListing(
      { retailerId: retailer.id, categoryId },
      { externalId, title, url: `https://example.invalid/p/${externalId}`, brandRaw, modelRaw: null, imageUrl: null, rating: null, reviewCount: null },
      harness.now(),
    )

  const giveSpecTable = (product: Product, specifications: Record<string, string>, packQuantity: number | null = null): void => {
    createProductRepository(harness.database.db).applyDetail(
      { retailerId: product.retailerId, categoryId },
      {
        externalId: product.externalId,
        title: product.title,
        url: product.url,
        brandRaw: product.brandRaw,
        modelRaw: product.modelRaw,
        imageUrl: null,
        rating: null,
        reviewCount: null,
        upc: null,
        rawAttributes: { source: 'test', specifications, pack_quantity: packQuantity, store_sku: null, upc_raw: null },
      },
      harness.now(),
    )
  }

  const stored = (id: number): Product => createProductRepository(harness.database.db).findById(id) as Product
  const attributesOf = (id: number) => parseJsonColumn(productAttributesSchema, stored(id).attributes ?? '', 'products.attributes')
  const run = (job = harness.startJob('normalize'), overrides: Partial<NormalizeDeps> = {}) => createNormalizeStage(deps(overrides))(harness.context(job))

  it('gives every product of the retailer its attribute record and scope, and leaves the other retailer alone', async () => {
    const cell = plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    const charger = plant('100002', 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries')
    const other = plant('SIM-1', 'Energizer MAX Alkaline AA Batteries (8-Pack)', 'Energizer', harness.lowes)

    const result = await run()

    expect(result.status).toBe('succeeded')
    expect(stored(cell.id)).toMatchObject({ attributesVersion: NORMALIZER_VERSION, attributesComplete: true, brandNorm: 'energizer', modelNorm: null, packCount: 36, inScope: true, scopeReason: null })
    expect(attributesOf(cell.id)).toMatchObject({
      schema_version: 1,
      size: { value: 'AA', source: 'title', conflict: null },
      chemistry: { value: 'alkaline' },
      product_line: { value: 'max' },
      performance_tier: 'standard',
    })
    expect(stored(charger.id)).toMatchObject({ inScope: false, scopeReason: 'charger', attributesComplete: false })
    expect(stored(other.id)).toMatchObject({ attributes: null, attributesVersion: null, inScope: null })
  })

  it('never changes what was collected', async () => {
    const before = plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    harness.advance()
    await run()
    const after = stored(before.id)
    expect(after).toMatchObject({ title: before.title, brandRaw: before.brandRaw, lastSeenAt: before.lastSeenAt, status: before.status, firstSeenAt: before.firstSeenAt })
    expect(after.updatedAt).toBe(harness.now())
  })

  it('counts what it found', async () => {
    plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    plant('100002', 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries')
    plant('100003', 'Coppertop C and D Alkaline Batteries (8-Pack)', 'Duracell')
    plant('100004', '12-Volt 10 Ah F2 Terminal Sealed Lead Acid (SLA) AGM Rechargeable Battery', 'UPG')
    plant('100005', 'AA Alkaline Batteries (4-Pack)', 'Acme Cells')
    plant('100006', 'AAA Alkaline Battery', null)
    plant('100007', '2032 Batteries (2 Pack), 3V Lithium Coin Batteries')
    plant('100008', 'Mystery Charger', 'Nobody')
    const conflicted = plant('100009', 'MAX AAA Batteries (16-Pack), Triple A Alkaline Batteries')
    giveSpecTable(conflicted, SPEC)
    const unbranded = plant('100010', '2016 Batteries (2 Pack), 3V Lithium Coin Batteries', 'Unbranded')

    const result = await run(undefined, { minCompleteBps: 0 })

    expect(result).toEqual({
      status: 'succeeded',
      stats: {
        products: 10,
        written: 10,
        unchanged: 0,
        in_scope: 6,
        out_of_scope: 4,
        out_charger: 2,
        out_multi_size: 1,
        out_vehicle_battery: 1,
        complete: 6,
        incomplete: 0,
        conflicts: 1,
        assumed_single: 1,
        // Two names: "acme cells", and none at all. The two products with no brand count once between them: one
        // has an empty brand field, the other's says "Unbranded", which is not a brand of that name.
        // Out-of-scope "Nobody" is not counted.
        unknown_brands: 2,
        // An Energizer coin cell names no line. Brands without lines in the dictionary are not counted.
        unknown_lines: 1,
      },
    })
    expect(attributesOf(conflicted.id)).toMatchObject({
      size: { value: 'AA', source: 'spec_table', conflict: { value: 'AAA', source: 'title' } },
      pack_count: { value: 36, source: 'spec_table', conflict: { value: 16, source: 'title' } },
      attribute_conflict: true,
    })
    expect(logged.find((line) => line.event === 'normalize_report')).toMatchObject({ level: 'warn', retailer: 'homedepot', unknown_brands: ', acme cells', incomplete_products: '' })
    // What the retailer wrote is kept as collected; the brand to compare by is none.
    expect(stored(unbranded.id)).toMatchObject({ brandRaw: 'Unbranded', brandNorm: null, inScope: true, attributesComplete: true })
  })

  it('writes nothing the second time', async () => {
    const product = plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    plant('100002', 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries')
    const job = harness.startJob('normalize')
    await run(job)
    const first = stored(product.id)
    harness.advance()

    const again = await run(job)

    expect(again.stats).toMatchObject({ products: 2, written: 0, unchanged: 2 })
    expect(stored(product.id)).toEqual(first)
  })

  it('rewrites every product when the normalizer has a new version', async () => {
    const product = plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    const job = harness.startJob('normalize')
    await run(job)

    const again = await run(job, { version: NORMALIZER_VERSION + 1 })

    expect(again.stats).toMatchObject({ written: 1, unchanged: 0 })
    expect(stored(product.id).attributesVersion).toBe(NORMALIZER_VERSION + 1)
  })

  it('picks up a specification table that arrived since the last run, and only that product', async () => {
    const product = plant('100001', 'MAX AA Batteries, Double A Alkaline Batteries')
    plant('100002', 'MAX AAA Batteries (8-Pack), Triple A Alkaline Batteries')
    const job = harness.startJob('normalize')
    await run(job)
    expect(attributesOf(product.id).pack_count).toEqual({ value: 1, source: 'assumed_single', conflict: null })

    giveSpecTable(product, SPEC, 36)
    const again = await run(job)

    expect(again.stats).toMatchObject({ written: 1, unchanged: 1 })
    expect(attributesOf(product.id).pack_count).toEqual({ value: 36, source: 'spec_table', conflict: null })
    expect(stored(product.id).packCount).toBe(36)
  })

  it('ends with a warning when too few in-scope products have complete attributes', async () => {
    plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
    plant('100002', 'AA Smoke Detectors Batteries, 4-Batteries Total', 'Kidde')
    plant('100003', 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries')

    const result = await run()

    expect(result).toMatchObject({ status: 'partial', errorCode: 'attributes_incomplete', stats: { in_scope: 2, complete: 1, incomplete: 1 } })
    expect(result.errorDetail).toContain('1 of 2 in-scope The Home Depot products')
    expect(logged.find((line) => line.event === 'normalize_report')).toMatchObject({ incomplete_products: '100002' })
  })

  it('succeeds with nothing to do', async () => {
    expect(await run()).toMatchObject({ status: 'succeeded', stats: { products: 0, written: 0, in_scope: 0, incomplete: 0 } })
    expect(logged.some((line) => line.event === 'normalize_report')).toBe(false)
  })

  it('writes in batches and stops between them when the run is cancelled', async () => {
    const ids = ['100001', '100002', '100003'].map((id) => plant(id, 'MAX AA Batteries (4-Pack), Double A Alkaline Batteries').id)
    let checks = 0
    const checkpoint = () => {
      checks += 1
      // One check before reading, one before each batch: stop before the second batch.
      if (checks > 2) throw new StageInterrupt('cancel')
    }
    const stage = createNormalizeStage(deps({ writeBatchSize: 1 }))

    await expect(stage(harness.context(harness.startJob('normalize'), { checkpoint }))).rejects.toBeInstanceOf(StageInterrupt)

    expect(ids.map((id) => stored(id).attributesVersion)).toEqual([NORMALIZER_VERSION, null, null])
  })

  it('writes nothing once the job is aborted', async () => {
    const product = plant('100001', 'MAX AA Batteries (4-Pack), Double A Alkaline Batteries')
    const controller = new AbortController()
    controller.abort()

    await expect(createNormalizeStage(deps())(harness.context(harness.startJob('normalize'), { signal: controller.signal }))).rejects.toBeInstanceOf(StageInterrupt)

    expect(stored(product.id).attributes).toBeNull()
  })

  it.each(['{"schema_version":1}', 'not json'])('reads a product whose stored details are unreadable (%s) from its title, and counts it', async (rawAttributes) => {
    const broken = plant('100001', 'MAX AA Batteries (4-Pack), Double A Alkaline Batteries')
    const sound = plant('100002', 'MAX AAA Batteries (8-Pack), Triple A Alkaline Batteries')
    harness.database.db.update(products).set({ rawAttributes }).where(eq(products.id, broken.id)).run()

    const result = await run()

    expect(result).toMatchObject({ status: 'succeeded', stats: { products: 2, written: 2, complete: 2, unreadable_details: 1 } })
    expect(stored(broken.id)).toMatchObject({ packCount: 4, inScope: true, attributesComplete: true })
    expect(stored(sound.id)).toMatchObject({ packCount: 8 })
  })

  it('leaves the unreadable-details count out when every row reads', async () => {
    plant('100001', 'MAX AA Batteries (4-Pack), Double A Alkaline Batteries')
    expect((await run()).stats).not.toHaveProperty('unreadable_details')
  })

  it('fails a job that names no retailer', async () => {
    const job = { ...harness.startJob('normalize'), retailerId: null }
    expect(await createNormalizeStage(deps())(harness.context(job))).toMatchObject({ status: 'failed', errorCode: 'bad_job' })
  })

  describe('a category of another profile', () => {
    /** A stand-in for the trash bag reader: every product a 13 gallon kitchen drawstring bag, 80 to the box, unless its title says "can". */
    const bagNormalizer: Normalizer = {
      version: 3,
      brandHasLines: () => false,
      normalize: (input): CategoryNormalized => {
        const isCan = input.title.includes('Can')
        const key = (value: string) => ({ value, source: 'title' as const, conflict: null })
        return {
          attributes: {
            schema_version: 2,
            profile: 'trash_bags',
            size: key('13_gal'),
            chemistry: key('kitchen'),
            rechargeable: key('drawstring'),
            pack_count: { value: 80, source: 'title', conflict: null },
            brand: { value: 'glad', source: 'structured_data', is_known: true },
            product_line: { value: 'forceflex', source: 'title' },
            performance_tier: 'standard',
            capacity_mah: { value: null, source: 'none' },
            is_multi_size: false,
            attribute_conflict: false,
            details: { scent: 'unscented' },
          },
          brandNorm: 'glad',
          modelNorm: null,
          packCount: 80,
          inScope: !isCan,
          scopeReason: isCan ? 'trash_can' : null,
          attributesComplete: true,
        }
      },
    }

    const bagsCategory = () =>
      createCategoryRepository(harness.database.db).upsertBySlug({ slug: 'trash-bags', name: 'Trash bags', parentSlug: null, matchingProfile: 'trash_bags', priority: 2, isActive: true }, harness.now())
        .category

    it("reads the category's products with its profile's reader, writes a version 2 record, and leaves the batteries alone", async () => {
      const battery = plant('100001', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
      categoryId = bagsCategory().id
      const bags = plant('200001', 'ForceFlex Tall Kitchen Drawstring Trash Bags, 13 Gallon (80-Count)', 'Glad')
      const can = plant('200002', '13 Gal. Step Trash Can', 'Glad')
      const job = harness.jobOf(startRun(harness.database.db, 'trash-bags', harness.now()).id, 'normalize')

      const result = await createNormalizeStage(deps({ categoryNormalizer: () => bagNormalizer }))(harness.context(job))

      expect(result).toMatchObject({ status: 'succeeded', stats: { products: 2, in_scope: 1, out_of_scope: 1, out_trash_can: 1 } })
      expect(stored(bags.id)).toMatchObject({ attributesVersion: 3, attributesComplete: true, brandNorm: 'glad', packCount: 80, inScope: true })
      expect(attributesOf(bags.id)).toMatchObject({ schema_version: 2, profile: 'trash_bags', size: { value: '13_gal' }, details: { scent: 'unscented' } })
      expect(stored(can.id)).toMatchObject({ inScope: false, scopeReason: 'trash_can' })
      expect(stored(battery.id).attributes).toBeNull()
      expect(logged.find((line) => line.event === 'normalize_done')).toMatchObject({ profile: 'trash_bags', version: 3 })
    })

    it("names the profile's keys when too few products can be matched", async () => {
      categoryId = bagsCategory().id
      plant('200001', 'Mystery bags', 'Glad')
      const job = harness.jobOf(startRun(harness.database.db, 'trash-bags', harness.now()).id, 'normalize')
      const incomplete: Normalizer = { ...bagNormalizer, normalize: (input) => ({ ...bagNormalizer.normalize(input), attributesComplete: false }) }

      const result = await createNormalizeStage(deps({ categoryNormalizer: () => incomplete }))(harness.context(job))

      expect(result).toMatchObject({ status: 'partial', errorCode: 'attributes_incomplete' })
      expect(result.status === 'partial' ? result.errorDetail : '').toContain('lack a capacity, bag type, closure or pack count')
    })
  })
})
