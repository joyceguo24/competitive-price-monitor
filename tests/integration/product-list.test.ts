import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadProductDetail, loadProductList } from '@/db/queries/product-list'
import { createProductRepository } from '@/db/repositories/products'
import { priceObservations, products } from '@/db/schema'
import { createAcquireStage } from '@/pipeline/stages/acquire'
import { createExtractStage } from '@/pipeline/stages/extract'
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

  it('shows at most the limit and still reports how many match', () => {
    expect(loadProductList(db(), {}, 2)).toMatchObject({ matching: 4, rows: [{}, {}] })
  })

  it('uses the newest observation that has not been superseded', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100000')
    const rows = db().select().from(priceObservations).where(eq(priceObservations.productId, product?.id ?? 0)).all()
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

  it('loads a product that never had a product call, and nothing for an unknown id', () => {
    const product = createProductRepository(db()).findByExternalId(harness.homeDepot.id, '100001')
    expect(loadProductDetail(db(), product?.id ?? 0, 10)).toMatchObject({ upc: null, specifications: {}, packQuantity: null, detailsFetchedAt: null })
    expect(loadProductDetail(db(), 9_999, 10)).toBeNull()
    expect(db().select().from(products).all()).toHaveLength(4)
  })
})
