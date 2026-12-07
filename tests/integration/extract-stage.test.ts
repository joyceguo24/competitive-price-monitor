import { readFileSync } from 'node:fs'
import { eq, inArray } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createReplaySource, type ReplaySource } from '@/acquire/replay-source'
import { SourceError } from '@/acquire/source'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository, type Product } from '@/db/repositories/products'
import { queueReparse } from '@/db/run-control'
import { priceObservations, products, snapshots as snapshotTable } from '@/db/schema'
import { createAcquireStage } from '@/pipeline/stages/acquire'
import { createExtractStage } from '@/pipeline/stages/extract'
import { StageInterrupt } from '@/pipeline/stage'
import { catalogSource, createStageHarness, detailBody, listingBody, noResultsBody, productIds, type StageHarness, STORE_ID } from './stage-helpers'

describe('extract stage', () => {
  let harness: StageHarness
  const db = () => harness.database.db
  const product = (externalId: string): Product => createProductRepository(db()).findByExternalId(harness.homeDepot.id, externalId) as Product
  const allProducts = () => db().select().from(products).all()
  const allObservations = () => db().select().from(priceObservations).all()

  /** One whole run: collect from the source, then parse. Returns the extract result. */
  const run = async (source: ReplaySource, detailCap = 2) => {
    const acquireJob = harness.startJob('acquire')
    const acquired = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: detailCap } }))(
      harness.context(acquireJob),
    )
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
    const extracted = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    return { acquired, extracted, runId: acquireJob.pipelineRunId, extractJob }
  }
  const nextRun = async (source: ReplaySource, previousRunId: number, detailCap = 2) => {
    harness.endRun(previousRunId)
    harness.advance()
    return run(source, detailCap)
  }

  beforeEach(() => {
    harness = createStageHarness()
  })

  afterEach(() => harness.destroy())

  it('parses what a run collected before its collection gave up, when asked to parse the run again', async () => {
    const acquireJob = harness.startJob('acquire')
    const source = catalogSource(productIds(30), (request) => (request.kind === 'detail' ? new SourceError('transient', 'timeout') : undefined))
    const acquired = await createAcquireStage(harness.acquireDeps(source))(harness.context(acquireJob))
    expect(acquired).toMatchObject({ status: 'partial', errorCode: 'calls_failed' })
    // The run ended without its parse job ever being queued, as when the collect job is stopped at its time limit.
    harness.endRun(acquireJob.pipelineRunId)
    expect(allObservations()).toEqual([])

    const [job] = queueReparse(db(), acquireJob.pipelineRunId, harness.now())
    const extracted = await createExtractStage(harness.extractDeps())(harness.context(job))
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { responses: 2, product_records: 30, observations_added: 30 } })
    expect(allProducts()).toHaveLength(30)
    expect(allObservations().every((row) => row.pipelineRunId === acquireJob.pipelineRunId && row.jobId === job.id)).toBe(true)
  })

  it('writes one product per item and one price observation per response that mentions it', async () => {
    const { extracted, runId, extractJob } = await run(catalogSource(productIds(30)))
    expect(extracted).toMatchObject({
      status: 'succeeded',
      stats: { responses: 4, unreadable: 0, product_records: 32, observations_added: 32, delisted: 0, parse_yield_bps: 10_000 },
    })
    expect(allProducts()).toHaveLength(30)
    expect(allObservations()).toHaveLength(32)
    const listed = allObservations().find((row) => row.productId === product('100005').id)
    expect(listed).toMatchObject({
      pageKind: 'listing',
      priceStatus: 'ok',
      priceCents: 1097,
      availability: 'in_stock',
      storeId: STORE_ID,
      zipCode: '10451',
      pipelineRunId: runId,
      jobId: extractJob.id,
      observedAt: harness.now(),
      supersededAt: null,
    })
  })

  it('fills a product from its search listing, then lets the product call outrank it', async () => {
    await run(catalogSource(productIds(30)))
    expect(product('100005')).toMatchObject({
      title: 'AA Batteries (100005)',
      listingTitle: 'AA Batteries (100005)',
      url: 'https://www.homedepot.com/p/battery-100005/100005',
      brandRaw: 'Energizer',
      modelRaw: 'M-100005',
      imageUrl: 'https://images.test/100005_1000.jpg',
      upc: null,
      detailsFetchedAt: null,
      status: 'active',
      isSimulated: false,
    })
    const detailed = product('100000')
    expect(detailed).toMatchObject({
      title: 'AA Batteries (100000) full title',
      listingTitle: 'AA Batteries (100000)',
      upc: '00039800068194',
      imageUrl: 'https://images.test/100000_detail.jpg',
      detailsFetchedAt: harness.now(),
    })
    expect(JSON.parse(detailed.rawAttributes ?? '{}')).toEqual({
      schema_version: 1,
      source: 'serpapi:home_depot_product',
      specifications: { 'Battery Size': 'AA' },
      pack_quantity: 8,
      store_sku: '9100000',
      upc_raw: '039800068194',
    })
  })

  it('changes nothing when it runs twice over the same responses', async () => {
    const { extractJob } = await run(catalogSource(productIds(30)))
    const before = { products: allProducts(), observations: allObservations() }
    const again = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(again).toMatchObject({ status: 'succeeded', stats: { observations_added: 0 } })
    expect({ products: allProducts(), observations: allObservations() }).toEqual(before)
  })

  it('never lets a later listing blank or replace what a product call filled, and never moves first-seen', async () => {
    const first = await run(catalogSource(productIds(30)))
    const firstSeen = product('100000').firstSeenAt
    const renamed = catalogSource(productIds(30), (request) =>
      request.kind === 'listing'
        ? listingBody({
            offset: request.offset,
            total: 30,
            ids: productIds(30).slice(request.offset, request.offset + 24),
            mangle: (items) => items.forEach((item) => Object.assign(item, { brand: undefined, model_number: undefined, thumbnails: undefined })),
          })
        : undefined,
    )
    await nextRun(renamed, first.runId, 0)
    expect(product('100000')).toMatchObject({
      title: 'AA Batteries (100000) full title',
      brandRaw: 'Energizer',
      modelRaw: 'M-100000',
      imageUrl: 'https://images.test/100000_detail.jpg',
      upc: '00039800068194',
      firstSeenAt: firstSeen,
      lastSeenAt: harness.now(),
    })
    // Without a product call on file, the newest listing is all we know.
    expect(product('100005')).toMatchObject({ brandRaw: null, modelRaw: null, firstSeenAt: firstSeen, lastSeenAt: harness.now() })
    expect(allObservations().filter((row) => row.productId === product('100005').id)).toHaveLength(2)
  })

  it('changes no product when an older run is parsed again after a newer one', async () => {
    const first = await run(catalogSource(productIds(3)), 3)
    const renamed = catalogSource(productIds(3), (request) =>
      request.kind === 'listing'
        ? listingBody({ offset: 0, total: 3, ids: productIds(3), titles: { '100000': 'New listing title' } })
        : request.productId === '100000'
          ? detailBody('100000', { title: 'New title' })
          : undefined,
    )
    await nextRun(renamed, first.runId, 3)
    const after = allProducts()
    expect(product('100000')).toMatchObject({ title: 'New title', listingTitle: 'New listing title', detailsFetchedAt: harness.now() })

    const again = await createExtractStage(harness.extractDeps())(harness.context(first.extractJob))
    expect(again).toMatchObject({ status: 'succeeded', stats: { observations_added: 0 } })
    expect(allProducts()).toEqual(after)
  })

  it('keeps what the listing supplied when a product call lacks it', async () => {
    const source = catalogSource(productIds(2), (request) => {
      if (request.productId !== '100000') return undefined
      const detail = JSON.parse(detailBody('100000')) as { product_results: Record<string, unknown> }
      const missing = ['brand', 'images', 'model_number']
      const rest = Object.fromEntries(Object.entries(detail.product_results).filter(([name]) => !missing.includes(name)))
      return JSON.stringify({ ...detail, product_results: rest })
    })
    await run(source, 1)
    expect(product('100000')).toMatchObject({
      title: 'AA Batteries (100000) full title',
      brandRaw: 'Energizer',
      modelRaw: 'M-100000',
      imageUrl: 'https://images.test/100000_1000.jpg',
      upc: '00039800068194',
    })
  })

  it('asks for a product call only for items never detailed or whose listing title changed, and never for out-of-scope items', async () => {
    const first = await run(catalogSource(productIds(6)), 3)
    db().update(products).set({ inScope: false, scopeReason: 'test' }).where(eq(products.externalId, '100004')).run()
    const second = catalogSource(productIds(6), (request) =>
      request.kind === 'listing' ? listingBody({ offset: 0, total: 6, ids: productIds(6), titles: { '100001': 'AA Batteries, new pack' } }) : undefined,
    )
    await nextRun(second, first.runId, 10)
    const detailCalls = second.requests().filter((url) => url.includes('product_id')).map((url) => url.match(/product_id=(\d+)/)?.[1])
    expect(detailCalls).toEqual(['100001', '100003', '100005'])
    expect(product('100001')).toMatchObject({ listingTitle: 'AA Batteries, new pack' })
  })

  it('spends its product calls first on compared products that are missing an attribute', async () => {
    const first = await run(catalogSource(productIds(6)), 0)
    db().update(products).set({ inScope: true, attributesComplete: true, brandNorm: 'energizer' }).run()
    db().update(products).set({ attributesComplete: false }).where(inArray(products.externalId, ['100003', '100005'])).run()
    const second = catalogSource(productIds(6))
    await nextRun(second, first.runId, 3)
    const detailCalls = second.requests().filter((url) => url.includes('product_id')).map((url) => url.match(/product_id=(\d+)/)?.[1])
    // The two with a gap go first; the room that is left goes to the others in the order the search showed them.
    expect(detailCalls).toEqual(['100003', '100005', '100000'])
  })

  it('spends the next ones on a compared product with no known brand: only a product call can supply it', async () => {
    const first = await run(catalogSource(productIds(6)), 0)
    db().update(products).set({ inScope: true, attributesComplete: true, brandNorm: 'energizer' }).run()
    db().update(products).set({ brandNorm: null }).where(inArray(products.externalId, ['100002', '100004'])).run()
    db().update(products).set({ attributesComplete: false }).where(inArray(products.externalId, ['100005'])).run()
    const calledIn = (source: ReturnType<typeof catalogSource>) => source.requests().filter((url) => url.includes('product_id')).map((url) => url.match(/product_id=(\d+)/)?.[1])
    const second = catalogSource(productIds(6))
    const secondRun = await nextRun(second, first.runId, 2)
    // The missing attribute keeps its place at the front; the first product with no brand follows it.
    expect(calledIn(second)).toEqual(['100005', '100002'])
    // The call is made once. With the brand still not known after it, the product is not asked about again run after run.
    expect(product('100002')).toMatchObject({ brandNorm: null })
    const third = catalogSource(productIds(6))
    await nextRun(third, secondRun.runId, 2)
    expect(calledIn(third)).toEqual(['100004', '100000'])
  })

  it('marks a product delisted only after it is missing from two complete searches in a row, and revives it when seen', async () => {
    const first = await run(catalogSource(productIds(3)), 0)
    const second = await nextRun(catalogSource(productIds(2)), first.runId, 0)
    expect(second.extracted).toMatchObject({ stats: { delisted: 0 } })
    expect(product('100002').status).toBe('active')
    const third = await nextRun(catalogSource(productIds(2)), second.runId, 0)
    expect(third.extracted).toMatchObject({ stats: { delisted: 1 } })
    expect(product('100002').status).toBe('delisted')
    expect(product('100001').status).toBe('active')
    expect(allObservations().filter((row) => row.productId === product('100002').id)).toHaveLength(1)
    await nextRun(catalogSource(productIds(3)), third.runId, 0)
    expect(product('100002').status).toBe('active')
  })

  it('delists nothing when a search was cut short by the page cap', async () => {
    const capped = async (pages: number, previousRunId?: number) => {
      if (previousRunId !== undefined) {
        harness.endRun(previousRunId)
        harness.advance()
      }
      const acquireJob = harness.startJob('acquire')
      const limits = { maxPagesPerQuery: pages, maxDetailCallsPerRun: 0 }
      await createAcquireStage(harness.acquireDeps(catalogSource(productIds(48)), { limits }))(harness.context(acquireJob))
      const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
      return { runId: acquireJob.pipelineRunId, result: await createExtractStage(harness.extractDeps())(harness.context(extractJob)) }
    }
    const first = await capped(2)
    const second = await capped(1, first.runId)
    const third = await capped(1, second.runId)
    expect(third.result).toMatchObject({ status: 'succeeded', stats: { delisted: 0 } })
    expect(allProducts().filter((row) => row.status === 'active')).toHaveLength(48)
  })

  it('counts a run that was collected but never parsed as a sighting, so one absence is not enough', async () => {
    const first = await run(catalogSource(productIds(3)), 0)
    harness.endRun(first.runId)
    harness.advance()
    // The second run is collected in full, but its parse step never runs.
    const collectedOnly = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(3)), { limits: { maxDetailCallsPerRun: 0 } }))(
      harness.context(collectedOnly),
    )
    const third = await nextRun(catalogSource(productIds(2)), collectedOnly.pipelineRunId, 0)
    expect(third.extracted).toMatchObject({ stats: { delisted: 0 } })
    expect(product('100002').status).toBe('active')
    const fourth = await nextRun(catalogSource(productIds(2)), third.runId, 0)
    expect(fourth.extracted).toMatchObject({ stats: { delisted: 1 } })
    expect(product('100002').status).toBe('delisted')
  })

  it('delists nothing when an older run is parsed again, and does not revive what was delisted since', async () => {
    const first = await run(catalogSource(productIds(4)), 0)
    const second = await nextRun(catalogSource(productIds(3)), first.runId, 0)
    const third = await nextRun(catalogSource(productIds(3)), second.runId, 0)
    expect(product('100003').status).toBe('delisted')
    const fourth = await nextRun(catalogSource(productIds(5)), third.runId, 0)
    await nextRun(catalogSource(productIds(5)), fourth.runId, 0)
    expect(product('100003').status).toBe('active')
    const before = allProducts()

    // Run 3 saw neither 100003 nor 100004, and run 2 before it did not either: parsed again, it must not delist them.
    const again = await createExtractStage(harness.extractDeps())(harness.context(third.extractJob))
    expect(again).toMatchObject({ status: 'succeeded', stats: { delisted: 0, observations_added: 0 } })
    expect(allProducts()).toEqual(before)
  })

  it('does not revive a delisted product when the run it was last seen in is parsed again', async () => {
    const first = await run(catalogSource(productIds(3)), 0)
    const second = await nextRun(catalogSource(productIds(2)), first.runId, 0)
    await nextRun(catalogSource(productIds(2)), second.runId, 0)
    expect(product('100002').status).toBe('delisted')
    await createExtractStage(harness.extractDeps())(harness.context(first.extractJob))
    expect(product('100002').status).toBe('delisted')
  })

  it('delists nothing when a search comes back empty, however often', async () => {
    const empty = () => catalogSource([], () => listingBody({ offset: 0, total: 0, ids: [] }))
    const first = await run(catalogSource(productIds(30)), 0)
    const second = await nextRun(empty(), first.runId, 0)
    const third = await nextRun(empty(), second.runId, 0)
    expect(third.extracted).toMatchObject({ status: 'succeeded', stats: { delisted: 0, delist_held: 0 } })
    const fourth = await nextRun(catalogSource(productIds(29)), third.runId, 0)
    expect(fourth.extracted).toMatchObject({ stats: { delisted: 0 } })
    expect(allProducts().filter((row) => row.status === 'active')).toHaveLength(30)
  })

  it('holds back a delisting that would remove a large share of the products at once', async () => {
    const first = await run(catalogSource(productIds(10)), 0)
    const second = await nextRun(catalogSource(productIds(5)), first.runId, 0)
    harness.endRun(second.runId)
    harness.advance()
    const acquireJob = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(5)), { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(acquireJob))
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
    const held = await createExtractStage(harness.extractDeps({ maxDelistShareBps: 2_000 }))(harness.context(extractJob))
    expect(held).toMatchObject({ status: 'succeeded', stats: { delisted: 0, delist_held: 5 } })
    expect(allProducts().filter((row) => row.status === 'active')).toHaveLength(10)
    const allowed = await createExtractStage(harness.extractDeps({ maxDelistShareBps: 5_000 }))(harness.context(extractJob))
    expect(allowed).toMatchObject({ stats: { delisted: 5, delist_held: 0 } })
  })

  it('does not delist a product the parser could not read but that is still listed', async () => {
    const withUnreadable = (count: number) =>
      catalogSource(productIds(count), (request) => {
        if (request.kind !== 'listing') return undefined
        const mangle = (items: Record<string, unknown>[]) => void (items[0].link = 'http://www.homedepot.com/p/x/100000')
        return listingBody({ offset: 0, total: count, ids: productIds(count), mangle })
      })
    const first = await run(catalogSource(productIds(20)), 0)
    const second = await nextRun(withUnreadable(19), first.runId, 0)
    const third = await nextRun(withUnreadable(19), second.runId, 0)
    // 100000 is on both pages but unreadable; 100019 is really gone.
    expect(third.extracted).toMatchObject({ status: 'succeeded', stats: { delisted: 1 } })
    expect(product('100000').status).toBe('active')
    expect(product('100019').status).toBe('delisted')
  })

  it('delists nothing when a page held a product that cannot even be named', async () => {
    const withNameless = () =>
      catalogSource(productIds(19), (request) => {
        if (request.kind !== 'listing') return undefined
        const mangle = (items: Record<string, unknown>[]) => void delete items[0].product_id
        return listingBody({ offset: 0, total: 19, ids: productIds(19), mangle })
      })
    const first = await run(catalogSource(productIds(20)), 0)
    const second = await nextRun(withNameless(), first.runId, 0)
    const third = await nextRun(withNameless(), second.runId, 0)
    expect(third.extracted).toMatchObject({ status: 'succeeded', stats: { delisted: 0 } })
    expect(allProducts().filter((row) => row.status === 'active')).toHaveLength(20)
  })

  it('takes a search whose last page matched nothing as complete, so delisting still works', async () => {
    const short = (count: number) => catalogSource(productIds(count), (request) => (request.offset === 48 ? noResultsBody() : undefined), 50)
    const first = await run(short(48), 0)
    const second = await nextRun(short(47), first.runId, 0)
    expect(second.extracted).toMatchObject({ status: 'succeeded', stats: { unreadable: 0, parse_yield_bps: 10_000, delisted: 0 } })
    const third = await nextRun(short(47), second.runId, 0)
    expect(third.extracted).toMatchObject({ status: 'succeeded', stats: { delisted: 1 } })
    expect(product('100047').status).toBe('delisted')
  })

  it('does not delist a product first seen after the earlier of the two searches', async () => {
    const first = await run(catalogSource(productIds(3)), 0)
    // In between, a search cut short by the page cap sees a new product.
    harness.endRun(first.runId)
    harness.advance()
    const cutShort = harness.startJob('acquire')
    const limits = { maxPagesPerQuery: 1, maxDetailCallsPerRun: 0 }
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(30)), { limits }))(harness.context(cutShort))
    await createExtractStage(harness.extractDeps())(harness.context(harness.jobOf(cutShort.pipelineRunId, 'extract')))
    expect(product('100010').status).toBe('active')

    const third = await nextRun(catalogSource(productIds(3)), cutShort.pipelineRunId, 0)
    // 100010 is in neither complete search, but it was not on file for the first of them.
    expect(third.extracted).toMatchObject({ status: 'succeeded', stats: { delisted: 0 } })
    expect(product('100010').status).toBe('active')
    const fourth = await nextRun(catalogSource(productIds(3)), third.runId, 0)
    expect(fourth.extracted).toMatchObject({ stats: { delisted: 21 } })
  })

  it('delists nothing when the search was not collected completely', async () => {
    const first = await run(catalogSource(productIds(30)), 0)
    const second = await nextRun(catalogSource(productIds(30)), first.runId, 0)
    const broken = catalogSource(productIds(30), (request) => (request.offset === 24 ? new SourceError('transient', 'timeout') : undefined))
    harness.endRun(second.runId)
    harness.advance()
    const acquireJob = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(broken, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(acquireJob))
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toMatchObject({ status: 'succeeded', stats: { delisted: 0, responses: 1 } })
    expect(allProducts().every((row) => row.status === 'active')).toBe(true)
  })

  it('records a hidden price and an out-of-stock item without a price or a guess', async () => {
    const source = catalogSource(productIds(3), (request) =>
      request.kind === 'listing'
        ? listingBody({
            offset: 0,
            total: 3,
            ids: productIds(3),
            mangle: (items) => {
              delete items[0].price
              items[1].pickup = { quantity: 0 }
            },
          })
        : undefined,
    )
    await run(source, 0)
    const byProduct = (externalId: string) => allObservations().find((row) => row.productId === product(externalId).id)
    expect(byProduct('100000')).toMatchObject({ priceStatus: 'hidden', priceCents: null, regularPriceCents: null })
    expect(byProduct('100001')).toMatchObject({ priceStatus: 'ok', availability: 'out_of_stock' })
  })

  /** Plants a response as a finished call, the way a later parser version or a slip in acquire could leave one. */
  const plant = (body: string, kind: 'listing' | 'detail', url: string) => {
    const acquireJob = harness.startJob('acquire')
    const snapshot = harness.snapshots.save(db(), {
      retailerId: harness.homeDepot.id,
      retailerSlug: 'homedepot',
      kind,
      url,
      body,
      storeIdSeen: null,
      capturedAt: harness.now(),
      captureMode: 'api',
    })
    const tasks = createFetchTaskRepository(db())
    const task = tasks.ensure({ pipelineRunId: acquireJob.pipelineRunId, retailerId: harness.homeDepot.id, url, kind })
    tasks.markDone(task.id, { jobId: acquireJob.id, snapshotId: snapshot.id, httpStatus: 200, fetchedAt: harness.now() })
    return { extractJob: harness.jobOf(acquireJob.pipelineRunId, 'extract'), snapshot }
  }
  const LISTING_URL = 'serpapi:home_depot?nao=0&ps=24&q=batteries&store_id=6891'

  it('stops as wrong_store, writing nothing, when an archived response is for another store', async () => {
    const body = listingBody({ offset: 0, total: 3, ids: productIds(3), storeId: '2414', storeName: 'Bangor' })
    const { extractJob, snapshot } = plant(body, 'listing', LISTING_URL)
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toEqual({
      status: 'failed',
      errorCode: 'wrong_store',
      errorDetail: `Archived response ${snapshot.id} is for store 2414 (Bangor), not store 6891`,
    })
    expect(allProducts()).toHaveLength(0)
    expect(allObservations()).toHaveLength(0)
  })

  it('stops as wrong_store when an archived product response echoes another store', async () => {
    const { extractJob } = plant(listingBody({ offset: 0, total: 1, ids: productIds(1) }), 'listing', LISTING_URL)
    const tasks = createFetchTaskRepository(db())
    const url = 'serpapi:home_depot_product?product_id=100000&store_id=6891'
    const snapshot = harness.snapshots.save(db(), {
      retailerId: harness.homeDepot.id,
      retailerSlug: 'homedepot',
      kind: 'detail',
      url,
      body: detailBody('100000', { storeId: '2414' }),
      storeIdSeen: '2414',
      capturedAt: harness.now(),
      captureMode: 'api',
    })
    const task = tasks.ensure({ pipelineRunId: extractJob.pipelineRunId, retailerId: harness.homeDepot.id, url, kind: 'detail' })
    tasks.markDone(task.id, { jobId: extractJob.id, snapshotId: snapshot.id, httpStatus: 200, fetchedAt: harness.now() })
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toMatchObject({ status: 'failed', errorCode: 'wrong_store' })
    expect(allProducts()).toHaveLength(0)
  })

  it('records a product stocked only at a nearby store as out of stock at ours, and carries on', async () => {
    const nearby = 'Midtown Manhattan (Relo 6177)'
    const source = catalogSource(productIds(6), (request) => {
      if (request.productId === '100001') return detailBody('100001', { storeName: nearby })
      if (request.kind !== 'listing') return undefined
      const mangle = (items: Record<string, unknown>[]) => void (items[2].pickup = { quantity: 4, store_name: nearby, distance: 5 })
      return listingBody({ offset: 0, total: 6, ids: productIds(6), mangle })
    })
    const { acquired, extracted } = await run(source, 6)
    expect(acquired.status).toBe('succeeded')
    expect(extracted.status).toBe('succeeded')
    const stock = (externalId: string, pageKind: string) =>
      allObservations().find((row) => row.productId === product(externalId).id && row.pageKind === pageKind)?.availability
    expect(stock('100001', 'detail')).toBe('out_of_stock')
    expect(stock('100000', 'detail')).toBe('in_stock')
    expect(stock('100002', 'listing')).toBe('out_of_stock')
    expect(stock('100003', 'listing')).toBe('in_stock')
    expect(allObservations().every((row) => row.priceStatus === 'ok' && row.storeId === STORE_ID)).toBe(true)
  })

  it('stops as wrong_store when most product responses report another store\'s stock', async () => {
    const source = catalogSource(productIds(6), (request) =>
      request.kind === 'detail' && request.productId !== '100000' ? detailBody(request.productId ?? '', { storeName: 'Bangor' }) : undefined,
    )
    const { extracted } = await run(source, 6)
    expect(extracted).toEqual({
      status: 'failed',
      errorCode: 'wrong_store',
      errorDetail: "5 of 6 product responses report another store's stock for products the search shows at Bronx Terminal",
    })
    expect(allProducts()).toHaveLength(0)
    expect(allObservations()).toHaveLength(0)
  })

  it('does not take products the search itself shows at a nearby store for a wrong store, however many there are', async () => {
    const nearby = 'Midtown Manhattan (Relo 6177)'
    // A later, small run: every product it details is one the pinned store does not stock.
    const source = catalogSource(productIds(6), (request) => {
      if (request.kind === 'detail') return detailBody(request.productId ?? '', { storeName: nearby })
      const mangle = (items: Record<string, unknown>[]) => items.forEach((item) => void (item.pickup = { quantity: 4, store_name: nearby, distance: 5 }))
      return listingBody({ offset: 0, total: 6, ids: productIds(6), mangle })
    })
    const { extracted } = await run(source, 6)
    expect(extracted).toMatchObject({ status: 'succeeded', stats: { observations_added: 12 } })
    expect(allObservations().every((row) => row.availability === 'out_of_stock' && row.priceStatus === 'ok')).toBe(true)
    expect(allProducts().every((row) => row.detailsFetchedAt !== null)).toBe(true)
  })

  it('stops as parser_drift, writing nothing, when too few products can be read', async () => {
    const body = listingBody({
      offset: 0,
      total: 10,
      ids: productIds(10),
      mangle: (items) => items.slice(0, 2).forEach((item) => delete item.title),
    })
    const { extractJob } = plant(body, 'listing', LISTING_URL)
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toEqual({
      status: 'failed',
      errorCode: 'parser_drift',
      errorDetail: 'Only 8 of 10 products could be read; the response format may have changed',
    })
    expect(allProducts()).toHaveLength(0)
  })

  it('tolerates a few unreadable products, and counts an unreadable page against the parser', async () => {
    const mostlyFine = listingBody({ offset: 0, total: 20, ids: productIds(20), mangle: (items) => void delete items[0].title })
    const fine = plant(mostlyFine, 'listing', LISTING_URL)
    const result = await createExtractStage(harness.extractDeps())(harness.context(fine.extractJob))
    expect(result).toMatchObject({ status: 'succeeded', stats: { product_records: 19, parse_yield_bps: 9_500 } })
    harness.endRun(fine.extractJob.pipelineRunId)

    const broken = plant(JSON.stringify({ search_metadata: { status: 'Success' }, search_information: [] }), 'listing', LISTING_URL)
    expect(await createExtractStage(harness.extractDeps())(harness.context(broken.extractJob))).toMatchObject({
      errorCode: 'parser_drift',
      errorDetail: 'Only 0 of 24 products could be read; the response format may have changed',
    })
  })

  it('stops as parser_drift when most products come without a price, as they would if the price field were renamed', async () => {
    const body = listingBody({ offset: 0, total: 10, ids: productIds(10), mangle: (items) => items.forEach((item) => delete item.price) })
    const { extractJob } = plant(body, 'listing', LISTING_URL)
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toEqual({
      status: 'failed',
      errorCode: 'parser_drift',
      errorDetail: '10 of 10 products came without a price; the response format may have changed',
    })
    expect(allProducts()).toHaveLength(0)
    expect(allObservations()).toHaveLength(0)
  })

  it('accepts a few products without a price', async () => {
    const body = listingBody({ offset: 0, total: 10, ids: productIds(10), mangle: (items) => items.slice(0, 2).forEach((item) => delete item.price) })
    const { extractJob } = plant(body, 'listing', LISTING_URL)
    const result = await createExtractStage(harness.extractDeps({ maxHiddenPriceBps: 2_000 }))(harness.context(extractJob))
    expect(result).toMatchObject({ status: 'succeeded', stats: { hidden_prices: 2 } })
  })

  it('stops as snapshot_corrupt when an archived response was changed on disk', async () => {
    const { extractJob, snapshot } = plant(listingBody({ offset: 0, total: 1, ids: productIds(1) }), 'listing', LISTING_URL)
    db().update(snapshotTable).set({ contentHash: 'f'.repeat(64) }).where(eq(snapshotTable.id, snapshot.id)).run()
    expect(await createExtractStage(harness.extractDeps())(harness.context(extractJob))).toMatchObject({
      status: 'failed',
      errorCode: 'snapshot_corrupt',
    })
  })

  it('fails when the run collected nothing, and does nothing for a retailer whose prices are entered by hand', async () => {
    const job = harness.startJob('extract')
    expect(await createExtractStage(harness.extractDeps())(harness.context(job))).toMatchObject({ status: 'failed', errorCode: 'nothing_to_extract' })
    const lowesJob = harness.jobOf(job.pipelineRunId, 'extract', harness.lowes)
    expect(await createExtractStage(harness.extractDeps())(harness.context(lowesJob))).toEqual({ status: 'succeeded', stats: { responses: 0 } })
  })

  it('writes nothing once the job is aborted', async () => {
    const { extractJob } = plant(listingBody({ offset: 0, total: 3, ids: productIds(3) }), 'listing', LISTING_URL)
    const controller = new AbortController()
    controller.abort()
    let checks = 0
    const checkpoint = () => {
      checks += 1
      // Let the read-only pass finish, then stop at the first write.
      if (checks > 2) throw new StageInterrupt('lost')
    }
    const stage = createExtractStage(harness.extractDeps())
    await expect(stage(harness.context(extractJob, { checkpoint, signal: controller.signal }))).rejects.toBeInstanceOf(StageInterrupt)
    expect(allProducts()).toHaveLength(0)
  })

  it('parses the real saved responses end to end', async () => {
    const saved = (name: string) => readFileSync(`spike/fixtures/serpapi/${name}.json`, 'utf8')
    const source = createReplaySource((request) =>
      request.url.includes('product_id') ? saved('t4-product-100232088-store6891') : saved('t3-aa-store6891'),
    )
    const acquireJob = harness.startJob('acquire')
    const limits = { maxPagesPerQuery: 1, maxDetailCallsPerRun: 1 }
    await createAcquireStage(harness.acquireDeps(source, { limits }))(harness.context(acquireJob))
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
    const result = await createExtractStage(harness.extractDeps())(harness.context(extractJob))
    expect(result).toMatchObject({ status: 'succeeded', stats: { product_records: 24, observations_added: 24, parse_yield_bps: 10_000 } })
    expect(allProducts()).toHaveLength(23)
    expect(product('100232088')).toMatchObject({ brandRaw: 'Energizer', modelRaw: 'E91SBP36H', upc: '00039800068194' })
    const current = createPriceObservationRepository(db()).findCurrentByProduct(product('100232088').id, 5)
    expect(current.map((row) => [row.pageKind, row.priceCents, row.regularPriceCents, row.isPromo])).toEqual([
      ['detail', 1587, 2187, true],
      ['listing', 1587, 2187, true],
    ])
  })
})

describe('price observation versions', () => {
  let harness: StageHarness
  beforeEach(() => {
    harness = createStageHarness()
  })
  afterEach(() => harness.destroy())

  it('adds a row for a newer parser and stamps the older one superseded, without editing its facts', async () => {
    const acquireJob = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(1)), { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(acquireJob))
    await createExtractStage(harness.extractDeps())(harness.context(harness.jobOf(acquireJob.pipelineRunId, 'extract')))
    const db = harness.database.db
    const [original] = db.select().from(priceObservations).all()
    const observations = createPriceObservationRepository(db)
    const { extractorVersion } = original
    const reread = {
      productId: original.productId,
      snapshotId: original.snapshotId,
      jobId: original.jobId,
      pipelineRunId: original.pipelineRunId,
      observedAt: original.observedAt,
      pageKind: original.pageKind,
      storeId: original.storeId,
      zipCode: original.zipCode,
      extractorVersion: extractorVersion + 1,
      price: {
        priceStatus: 'ok' as const,
        priceCents: (original.priceCents ?? 0) + 100,
        regularPriceCents: null,
        isPromo: false,
        promoText: null,
        availability: 'in_stock' as const,
      },
    }
    expect(observations.record(reread, harness.now() + 5)).toBe('inserted')
    expect(observations.record(reread, harness.now() + 9)).toBe('unchanged')
    const rows = db.select().from(priceObservations).all()
    expect(rows).toHaveLength(2)
    expect(rows[0]).toEqual({ ...original, supersededAt: harness.now() + 5 })
    expect(observations.findCurrentByProduct(original.productId, 5).map((row) => row.extractorVersion)).toEqual([extractorVersion + 1])
    // An older parser reading the same response again never displaces the newer row.
    expect(observations.record({ ...reread, extractorVersion }, harness.now() + 20)).toBe('unchanged')
  })
})
