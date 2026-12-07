import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import { normalizeProduct } from '@/core/normalize/normalize'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import { loadProductDetail, loadProductList } from '@/db/queries/product-list'
import { createProductRepository } from '@/db/repositories/products'
import { priceObservations, products } from '@/db/schema'
import { silentLogger } from '@/lib/logger'
import { createAcquireStage } from '@/pipeline/stages/acquire'
import { createExtractStage } from '@/pipeline/stages/extract'
import { createNormalizeStage } from '@/pipeline/stages/normalize'
import { catalogSource, createStageHarness, listingBody, productIds, type StageHarness } from './stage-helpers'

describe('product list', () => {
  let harness: StageHarness
  const db = () => harness.database.db

  beforeEach(async () => {
    harness = createStageHarness()
    const ids = productIds(4)
    const source = catalogSource(ids, (request) =>
      request.kind === 'listing'
        ? listingBody({
            offset: 0,
            total: 4,
            ids,
            mangle: (items) => {
              items[1].brand = 'Duracell'
              items[2].brand = 'Duracell'
              delete items[2].price
              delete items[3].brand
            },
          })
        : undefined,
    )
    const job = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 1 } }))(harness.context(job))
    await createExtractStage(harness.extractDeps())(harness.context(harness.jobOf(job.pipelineRunId, 'extract')))
  })

  afterEach(() => harness.destroy())

  it('lists every product with its newest price, and the choices for the filters', () => {
    const list = loadProductList(db(), {}, 100)
    expect(list).toMatchObject({ collected: 4, matching: 4, brands: ['Duracell', 'Energizer'] })
    expect(list.retailers.map((retailer) => retailer.name).sort()).toEqual(["Lowe's", 'The Home Depot'])
    expect(list.rows.map((row) => [row.externalId, row.brand, row.latest?.priceStatus, row.latest?.priceCents])).toEqual([
      ['100003', null, 'ok', 897],
      ['100001', 'Duracell', 'ok', 697],
      ['100002', 'Duracell', 'hidden', null],
      ['100000', 'Energizer', 'ok', 597],
    ])
    expect(list.rows[3]).toMatchObject({ retailerName: 'The Home Depot', status: 'active', isSimulated: false, model: 'M-100000' })
  })

  it('filters by retailer, brand and price status, and counts what matches', () => {
    expect(loadProductList(db(), { retailerId: harness.lowes.id }, 100)).toMatchObject({ collected: 4, matching: 0, rows: [] })
    expect(loadProductList(db(), { retailerId: harness.homeDepot.id }, 100).matching).toBe(4)
    expect(loadProductList(db(), { brand: 'Duracell' }, 100).rows.map((row) => row.externalId)).toEqual(['100001', '100002'])
    expect(loadProductList(db(), { priceStatus: 'hidden' }, 100).rows.map((row) => row.externalId)).toEqual(['100002'])
    expect(loadProductList(db(), { brand: 'Duracell', priceStatus: 'ok' }, 100).rows.map((row) => row.externalId)).toEqual(['100001'])
    expect(loadProductList(db(), { brand: "x' or '1'='1" }, 100).matching).toBe(0)
  })

  it('finds products by a word of their title, item number, model or brand, whatever its case', () => {
    expect(loadProductList(db(), { query: '100002' }, 100).rows.map((row) => row.externalId)).toEqual(['100002'])
    expect(loadProductList(db(), { query: 'm-10000' }, 100).matching).toBe(4)
    expect(loadProductList(db(), { query: 'DURACELL' }, 100).rows.map((row) => row.externalId)).toEqual(['100001', '100002'])
    expect(loadProductList(db(), { query: 'aa batteries (100003)' }, 100).rows.map((row) => row.externalId)).toEqual(['100003'])
    expect(loadProductList(db(), { query: 'duracell', priceStatus: 'ok' }, 100).rows.map((row) => row.externalId)).toEqual(['100001'])
  })

  it('finds a product only when every word of a search is somewhere in it, in any field and any order', () => {
    // The brand is in its own field and the size in the title: a search for both finds the products that have both.
    expect(loadProductList(db(), { query: 'duracell aa' }, 100).rows.map((row) => row.externalId)).toEqual(['100001', '100002'])
    expect(loadProductList(db(), { query: 'aa   DURACELL' }, 100).matching).toBe(2)
    expect(loadProductList(db(), { query: 'duracell 100002' }, 100).rows.map((row) => row.externalId)).toEqual(['100002'])
    // Product 100003 has no brand on file, so no word of a brand finds it.
    expect(loadProductList(db(), { query: 'duracell m-100003' }, 100).matching).toBe(0)
  })

  it('reads at most the configured number of words, so a long search costs no more than a short one', () => {
    const words = DEFAULTS.dashboard.maxSearchWords
    const padded = ['duracell', ...Array.from({ length: words }, () => 'aa'), 'no-such-word'].join(' ')
    // The word past the limit is not read, so it rules nothing out.
    expect(loadProductList(db(), { query: padded }, 100).matching).toBe(2)
  })

  it('reads a search as plain text: wildcards and quotes find only themselves', () => {
    expect(loadProductList(db(), { query: '%' }, 100).matching).toBe(0)
    expect(loadProductList(db(), { query: '_' }, 100).matching).toBe(0)
    expect(loadProductList(db(), { query: '\\' }, 100).matching).toBe(0)
    expect(loadProductList(db(), { query: "x' or '1'='1" }, 100).matching).toBe(0)
    expect(loadProductList(db(), { query: 'no such battery' }, 100)).toMatchObject({ collected: 4, matching: 0, rows: [] })
  })

  it('shows at most the limit and still reports how many match', () => {
    expect(loadProductList(db(), {}, 2)).toMatchObject({ matching: 4, rows: [{}, {}] })
  })

  it('uses the newest observation that has not been superseded', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100000')
    const rows = db()
      .select()
      .from(priceObservations)
      .where(eq(priceObservations.productId, product?.id ?? 0))
      .all()
    expect(rows.map((row) => row.pageKind)).toEqual(['listing', 'detail'])
    db().update(priceObservations).set({ supersededAt: harness.now() }).where(eq(priceObservations.id, rows[1].id)).run()
    db().update(priceObservations).set({ priceCents: 111 }).where(eq(priceObservations.id, rows[0].id)).run()
    const row = loadProductList(db(), { brand: 'Energizer' }, 100).rows[0]
    expect(row.latest?.priceCents).toBe(111)
  })

  it('shows a product with no price recorded as having none', () => {
    db().delete(priceObservations).run()
    const list = loadProductList(db(), {}, 100)
    expect(list.rows.every((row) => row.latest === null)).toBe(true)
    expect(loadProductList(db(), { priceStatus: 'ok' }, 100).matching).toBe(0)
  })

  it('loads one product in full, with what its product call added and its price history', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100000')
    const detail = loadProductDetail(db(), product?.id ?? 0, 10)
    expect(detail).toMatchObject({
      externalId: '100000',
      title: 'AA Batteries (100000) full title',
      url: 'https://www.homedepot.com/p/battery-100000/100000',
      upc: '00039800068194',
      specifications: { 'Battery Size': 'AA' },
      packQuantity: 8,
      detailsFetchedAt: harness.now(),
      latest: { priceStatus: 'ok', priceCents: 597 },
    })
    expect(detail?.history.map((row) => row.pageKind)).toEqual(['detail', 'listing'])
    expect(loadProductDetail(db(), product?.id ?? 0, 1)?.history).toHaveLength(1)
  })

  describe('after normalizing', () => {
    const idOf = (externalId: string): number => createProductRepository(db()).findByExternalId(harness.homeDepot.id, externalId)?.id ?? 0
    const retitle = (externalId: string, title: string) =>
      db()
        .update(products)
        .set({ title })
        .where(eq(products.id, idOf(externalId)))
        .run()
    const normalize = () =>
      createNormalizeStage({ db: db(), version: NORMALIZER_VERSION, normalize: normalizeProduct, writeBatchSize: 100, minCompleteBps: 0, reportLimit: 5, now: harness.now, log: silentLogger })(
        harness.context(harness.startJob('normalize')),
      )

    beforeEach(async () => {
      harness.endRun(1)
      retitle('100000', 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
      retitle('100001', 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries')
      retitle('100002', 'AA Smoke Detector Batteries (4-Pack)')
      retitle('100003', '12-Volt 10 Ah F2 Terminal Sealed Lead Acid (SLA) AGM Rechargeable Battery')
      await normalize()
    })

    it('lists compared products by default, and the others under the scope filter', () => {
      const idsOf = (scope?: 'in' | 'out' | 'incomplete' | 'all') =>
        loadProductList(db(), scope === undefined ? {} : { scope }, 100)
          .rows.map((row) => row.externalId)
          .sort()
      expect(idsOf()).toEqual(['100000', '100002'])
      expect(idsOf('in')).toEqual(['100000', '100002'])
      expect(idsOf('out')).toEqual(['100001', '100003'])
      expect(idsOf('incomplete')).toEqual(['100002'])
      expect(idsOf('all')).toEqual(['100000', '100001', '100002', '100003'])
      expect(loadProductList(db(), { scope: 'out' }, 100)).toMatchObject({ collected: 4, matching: 2 })
      expect(loadProductList(db(), { scope: 'out', brand: 'Duracell' }, 100).matching).toBe(1)
    })

    it('shows each row its size and count, or why it is not compared', () => {
      const scopes = Object.fromEntries(loadProductList(db(), { scope: 'all' }, 100).rows.map((row) => [row.externalId, row.scope]))
      expect(scopes).toEqual({
        // The product call's pack quantity outranks the count in the title.
        '100000': { inScope: true, reason: null, isComplete: true, size: 'AA', packCount: 8 },
        '100001': { inScope: false, reason: 'charger', isComplete: false, size: 'multiple', packCount: 1 },
        '100002': { inScope: true, reason: null, isComplete: false, size: 'AA', packCount: 4 },
        '100003': { inScope: false, reason: 'vehicle_battery', isComplete: false, size: 'unknown', packCount: 1 },
      })
    })

    it('loads the attribute record of one product', () => {
      expect(loadProductDetail(db(), idOf('100000'), 10)).toMatchObject({
        scope: { inScope: true, isComplete: true, size: 'AA', packCount: 8 },
        attributes: {
          schema_version: 1,
          size: { value: 'AA', source: 'spec_table', conflict: null },
          chemistry: { value: 'alkaline', source: 'title' },
          pack_count: { value: 8, source: 'structured_data', conflict: { value: 36, source: 'title' } },
          product_line: { value: 'max' },
          attribute_conflict: true,
        },
      })
    })

    it('does not trust a stored reason or size it does not know', () => {
      db()
        .update(products)
        .set({ scopeReason: 'made_up', attributes: null })
        .where(eq(products.id, idOf('100001')))
        .run()
      const row = loadProductList(db(), { scope: 'out' }, 100).rows.find((candidate) => candidate.externalId === '100001')
      expect(row?.scope).toMatchObject({ inScope: false, reason: null, size: 'unknown' })
    })
  })

  it('shows a product whose stored record cannot be read as not normalized', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100001')
    for (const attributes of ['{"schema_version":99}', 'not json']) {
      db()
        .update(products)
        .set({ attributes })
        .where(eq(products.id, product?.id ?? 0))
        .run()
      expect(loadProductDetail(db(), product?.id ?? 0, 10)).toMatchObject({ attributes: null })
      expect(loadProductList(db(), { scope: 'all' }, 100).rows.find((row) => row.externalId === '100001')).toBeDefined()
    }
  })

  it('shows a product that was never normalized as such', () => {
    expect(loadProductList(db(), {}, 100).rows.every((row) => row.scope === null)).toBe(true)
    expect(loadProductList(db(), { scope: 'out' }, 100).matching).toBe(0)
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100001')
    expect(loadProductDetail(db(), product?.id ?? 0, 10)).toMatchObject({ scope: null, attributes: null })
  })

  it('loads a product that never had a product call, and nothing for an unknown id', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100001')
    expect(loadProductDetail(db(), product?.id ?? 0, 10)).toMatchObject({ upc: null, specifications: {}, packQuantity: null, detailsFetchedAt: null })
    expect(loadProductDetail(db(), 9_999, 10)).toBeNull()
    expect(db().select().from(products).all()).toHaveLength(4)
  })
})
