import { type SnapshotStore, SnapshotIntegrityError } from '@/acquire/snapshot-store'
import { checkStore, type StoreSeen } from '@/core/prices/price-fact'
import { type Db, writeTransaction } from '@/db/connection'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository, type ListingFields, type ProductScope } from '@/db/repositories/products'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { extractProduct, HD_PRODUCT_EXTRACTOR_VERSION, isHeldElsewhere, type ProductDetail, stockAtStore } from '@/extract/homedepot/product'
import { extractSearchPage, HD_SEARCH_EXTRACTOR_VERSION, type ListingPage } from '@/extract/homedepot/search'
import type { Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { hasUnnamedProducts, isDiscoveryComplete, itemNumbersOf, type PageRead } from './discovery'

/**
 * Turns a run's archived responses into products and price observations
 * (design doc 5.6 and 4.2). Everything is parsed and checked first; only when
 * the store is right and the parsers still fit is anything written. Running
 * it twice writes nothing new.
 */

export type ExtractDeps = Readonly<{
  db: Db
  snapshots: SnapshotStore
  /** Below this share of readable products, the parser no longer fits the responses. */
  minParseYieldBps: number
  /** Above this share of products without a price, the parser is taken to have lost the price field. */
  maxHiddenPriceBps: number
  /** Above this share of product responses reporting another store's stock, the calls are not answered for our store. */
  maxStockElsewhereBps: number
  /** The fewest product responses the check above is applied to. */
  minStockSample: number
  /** A run that would delist more than this share of the active products delists none. */
  maxDelistShareBps: number
  /** Products an unreadable search page is counted as, and the step between page offsets. */
  pageSize: number
  now: () => number
  log: Logger
}>

const BPS = 10_000
/** How many earlier runs to look through for the last complete search. */
const DELIST_LOOKBACK_RUNS = 5
const DETAIL_SOURCE = 'serpapi:home_depot_product'

type Reading =
  | Readonly<{ kind: 'listing'; task: FetchTask; snapshotId: number; page: ListingPage }>
  | Readonly<{ kind: 'detail'; task: FetchTask; snapshotId: number; product: ProductDetail }>
  | Readonly<{ kind: 'unreadable'; task: FetchTask; code: string }>

type Work = Readonly<{ deps: ExtractDeps; context: StageContext; retailer: Retailer; runId: number; scope: ProductScope }>

type Totals = Readonly<{ products: number; observations: number }>

const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

function read(work: Work, task: FetchTask): Reading {
  const snapshot = task.snapshotId === null ? null : createSnapshotRepository(work.deps.db).findById(task.snapshotId)
  if (snapshot === null) return { kind: 'unreadable', task, code: 'snapshot_missing' }
  const body = work.deps.snapshots.read(snapshot)
  if (task.kind === 'listing') {
    const page = extractSearchPage(body)
    return page.ok ? { kind: 'listing', task, snapshotId: snapshot.id, page: page.value } : { kind: 'unreadable', task, code: page.code }
  }
  const product = extractProduct(body)
  return product.ok
    ? { kind: 'detail', task, snapshotId: snapshot.id, product: product.value }
    : { kind: 'unreadable', task, code: product.code }
}

const storeOf = (reading: Reading): StoreSeen | null => {
  // A search that matched nothing carries no store and no product.
  if (reading.kind === 'listing') return reading.page.isNoResults ? null : reading.page.store
  return reading.kind === 'detail' ? reading.product.store : null
}

/** The name the search pages gave our store. Product responses name only the store that holds the stock. */
const pinnedStoreName = (readings: readonly Reading[]): string | null =>
  readings.flatMap((reading) => (reading.kind === 'listing' && reading.page.store.name !== null ? [reading.page.store.name] : []))[0] ?? null

/**
 * The first response that is not for the retailer's store, if any. One is
 * enough to stop (design doc 5.5). A product stocked only at a nearby store
 * is normal, and the run's own search page says so too. Only a product
 * response that contradicts its search page counts: the page put the stock at
 * our store, the product call names another. Most of them doing so means the
 * product calls are being answered for some other store.
 */
function findWrongStore(deps: ExtractDeps, retailer: Retailer, readings: readonly Reading[]): StageResult | null {
  const storeId = retailer.storeId ?? ''
  for (const reading of readings) {
    const seen = storeOf(reading)
    if (seen !== null && checkStore({ id: storeId, name: null }, seen) !== 'ok') {
      return failed(
        'wrong_store',
        `Archived response ${reading.task.snapshotId} is for store ${seen.id ?? 'unknown'} (${seen.name ?? 'no name'}), not store ${storeId}`,
      )
    }
  }
  const name = pinnedStoreName(readings)
  const stockedHere = new Set(
    readings.flatMap((reading) => (reading.kind === 'listing' ? reading.page.items : [])).flatMap((item) =>
      item.price.availability === 'in_stock' ? [item.externalId] : [],
    ),
  )
  const comparable = readings.flatMap((reading) =>
    reading.kind === 'detail' && reading.product.stock.storeName !== undefined && stockedHere.has(reading.product.externalId)
      ? [reading.product]
      : [],
  )
  const elsewhere = comparable.filter((product) => isHeldElsewhere(product, name)).length
  if (comparable.length >= deps.minStockSample && elsewhere * BPS > comparable.length * deps.maxStockElsewhereBps) {
    const detail = `${elsewhere} of ${comparable.length} product responses report another store's stock for products the search shows at ${name ?? storeId}`
    return failed('wrong_store', detail)
  }
  return null
}

/** States every product's stock for our store. Stock a nearby store holds is not ours. */
const atOurStore = (readings: readonly Reading[]): readonly Reading[] => {
  const name = pinnedStoreName(readings)
  return readings.map((reading) => (reading.kind === 'detail' ? { ...reading, product: stockAtStore(reading.product, name) } : reading))
}

type Yield = Readonly<{ good: number; total: number; hidden: number }>

/**
 * The drift canary. `good` counts products whose id, title and price status
 * could be read. `hidden` counts those that came without a price: a few are
 * normal, but if the provider renamed the price field every product would
 * look "hidden", so too many of them is treated as drift as well.
 */
function parseYield(readings: readonly Reading[], pageSize: number): Yield {
  const counts = readings.map((reading): Yield => {
    if (reading.kind === 'unreadable') return { good: 0, total: reading.task.kind === 'listing' ? pageSize : 1, hidden: 0 }
    const prices = reading.kind === 'detail' ? [reading.product.price] : reading.page.items.map((item) => item.price)
    return {
      good: prices.filter((price) => price.priceStatus !== 'parse_failed').length,
      total: prices.length + (reading.kind === 'listing' ? reading.page.rejected : 0),
      hidden: prices.filter((price) => price.priceStatus === 'hidden').length,
    }
  })
  return counts.reduce((sum, count) => ({ good: sum.good + count.good, total: sum.total + count.total, hidden: sum.hidden + count.hidden }), {
    good: 0,
    total: 0,
    hidden: 0,
  })
}

/** The reason the parsers no longer seem to fit the responses, or null when they do. */
function findDrift(deps: ExtractDeps, { good, total, hidden }: Yield): StageResult | null {
  if (good * BPS < total * deps.minParseYieldBps) {
    return failed('parser_drift', `Only ${good} of ${total} products could be read; the response format may have changed`)
  }
  if (hidden * BPS > total * deps.maxHiddenPriceBps) {
    return failed('parser_drift', `${hidden} of ${total} products came without a price; the response format may have changed`)
  }
  return null
}

const listingFields = (item: ListingFields): ListingFields => ({
  externalId: item.externalId,
  title: item.title,
  url: item.url,
  brandRaw: item.brandRaw,
  modelRaw: item.modelRaw,
  imageUrl: item.imageUrl,
  rating: item.rating,
  reviewCount: item.reviewCount,
})

const rawAttributesOf = (detail: ProductDetail) => ({
  source: DETAIL_SOURCE,
  specifications: detail.specifications,
  pack_quantity: detail.packQuantity,
  store_sku: detail.storeSku,
  upc_raw: detail.upcRaw,
})

/** Writes what one response says, in one transaction. */
function write(work: Work, reading: Exclude<Reading, { kind: 'unreadable' }>): Totals {
  const { retailer, context, runId, scope, deps } = work
  const seenAt = reading.task.fetchedAt ?? deps.now()
  const fact = { snapshotId: reading.snapshotId, jobId: context.job.id, pipelineRunId: runId, observedAt: seenAt }
  const place = { storeId: retailer.storeId, zipCode: retailer.storeZip }
  // Once aborted the job is no longer ours: write nothing.
  if (context.signal.aborted) context.checkpoint()
  return writeTransaction(deps.db, (tx) => {
    const products = createProductRepository(tx)
    const observations = createPriceObservationRepository(tx)
    if (reading.kind === 'detail') {
      const detail = reading.product
      const product = products.applyDetail(scope, { ...listingFields(detail), upc: detail.upc, rawAttributes: rawAttributesOf(detail) }, seenAt)
      const price = { extractorVersion: HD_PRODUCT_EXTRACTOR_VERSION, pageKind: 'detail' as const, price: detail.price }
      const outcome = observations.record({ ...fact, ...place, ...price, productId: product.id }, deps.now())
      return { products: 1, observations: outcome === 'inserted' ? 1 : 0 }
    }
    const inserted = reading.page.items.map((item) => {
      const product = products.upsertFromListing(scope, listingFields(item), seenAt)
      const price = { extractorVersion: HD_SEARCH_EXTRACTOR_VERSION, pageKind: 'listing' as const, price: item.price }
      return observations.record({ ...fact, ...place, ...price, productId: product.id }, deps.now()) === 'inserted' ? 1 : 0
    })
    return { products: inserted.length, observations: inserted.reduce<number>((sum, count) => sum + count, 0) }
  })
}

/** A run's search pages, when every one of them was collected and can still be read; null otherwise. */
function listingPagesOf(tasks: readonly FetchTask[], readings: readonly Reading[]): readonly PageRead[] | null {
  const listing = tasks.filter((task) => task.kind === 'listing')
  const pages = readings.flatMap((reading) => (reading.kind === 'listing' ? [{ url: reading.task.url, page: reading.page }] : []))
  const isWhole = listing.length > 0 && listing.every((task) => task.status === 'done') && pages.length === listing.length
  return isWhole ? pages : null
}

type EarlierSearch = Readonly<{ pages: readonly PageRead[]; collectedBy: number }>

/** An earlier run's search, read back from the archive, if it was collected in full and reaches its end. */
function earlierSearch(work: Work, runId: number): EarlierSearch | null {
  const tasks = createFetchTaskRepository(work.deps.db).findByRun(runId, work.retailer.id)
  try {
    const listing = tasks.filter((task) => task.kind === 'listing' && task.status === 'done')
    const pages = listingPagesOf(tasks, listing.map((task) => read(work, task)))
    if (pages === null || !isDiscoveryComplete(pages, work.deps.pageSize)) return null
    return { pages, collectedBy: Math.max(...listing.map((task) => task.fetchedAt ?? 0)) }
  } catch (error) {
    // An archive that cannot be trusted proves nothing.
    if (error instanceof SnapshotIntegrityError) return null
    throw error
  }
}

/** A search can show that a product is gone only if it found products and every one of them can be named. */
const provesAbsence = (pages: readonly PageRead[]): boolean => itemNumbersOf(pages).length > 0 && !hasUnnamedProducts(pages)

type Delisting = Readonly<{ delisted: number; held: number }>
const NO_DELISTING: Delisting = Object.freeze({ delisted: 0, held: 0 })

/**
 * The delist rule (design doc 5.4): a product missing from two complete
 * searches in a row is marked delisted. It is decided from the archived
 * search pages themselves, not from when a product row was last updated, so
 * a run that was collected but never parsed cannot cause a delisting, and a
 * search that was cut short, came back empty or held products that could not
 * be named proves nothing. Only the newest run decides: an older run parsed
 * again knows nothing of what has been seen since.
 */
function delist(work: Work, allTasks: readonly FetchTask[], readings: readonly Reading[]): Delisting {
  const { deps, retailer, scope } = work
  const tasks = createFetchTaskRepository(deps.db)
  const current = listingPagesOf(allTasks, readings)
  if (scope.categoryId === null || current === null || !isDiscoveryComplete(current, deps.pageSize)) return NO_DELISTING
  if (!provesAbsence(current) || tasks.hasLaterListingRun(retailer.id, scope.categoryId, work.runId)) return NO_DELISTING
  const earlierRuns = tasks.findEarlierListingRuns(retailer.id, scope.categoryId, work.runId, DELIST_LOOKBACK_RUNS)
  const previous = earlierRuns.reduce<EarlierSearch | null>((found, runId) => found ?? earlierSearch(work, runId), null)
  if (previous === null || !provesAbsence(previous.pages)) return NO_DELISTING
  const rule = {
    seen: new Set([...itemNumbersOf(current), ...itemNumbersOf(previous.pages)]),
    firstSeenBy: previous.collectedBy,
    maxShareBps: deps.maxDelistShareBps,
  }
  if (work.context.signal.aborted) work.context.checkpoint()
  const categoryIds = createCategoryRepository(deps.db).findActiveSubtreeIds(scope.categoryId)
  const outcome = writeTransaction(deps.db, (tx) => createProductRepository(tx).delistAbsent(retailer.id, categoryIds, rule, deps.now()))
  if (outcome.held > 0) deps.log.warn('delist_held', { retailer: retailer.slug, products: outcome.held })
  return outcome
}

function readAll(work: Work, tasks: readonly FetchTask[]): readonly Reading[] | StageResult {
  try {
    return tasks.map((task) => {
      work.context.checkpoint()
      return read(work, task)
    })
  } catch (error) {
    if (error instanceof SnapshotIntegrityError) return failed('snapshot_corrupt', error.message)
    throw error
  }
}

function extract(work: Work): StageResult {
  const allTasks = createFetchTaskRepository(work.deps.db).findByRun(work.runId, work.retailer.id)
  const done = allTasks.filter((task) => task.status === 'done')
  if (done.length === 0) return failed('nothing_to_extract', 'This run has no collected responses for the retailer')
  // Search pages first, so a product call's fuller record is written last.
  const ordered = [...done.filter((task) => task.kind === 'listing'), ...done.filter((task) => task.kind === 'detail')]
  const asReported = readAll(work, ordered)
  if ('status' in asReported) return asReported
  const wrongStore = findWrongStore(work.deps, work.retailer, asReported)
  if (wrongStore !== null) return wrongStore
  const readings = atOurStore(asReported)
  const parsed = parseYield(readings, work.deps.pageSize)
  const drift = findDrift(work.deps, parsed)
  if (drift !== null) return drift
  const usable = readings.filter((reading) => reading.kind !== 'unreadable')
  const totals = usable.reduce<Totals>((sum, reading, index) => {
    work.context.checkpoint()
    const written = write(work, reading)
    work.context.reportProgress(index + 1, usable.length)
    return { products: sum.products + written.products, observations: sum.observations + written.observations }
  }, { products: 0, observations: 0 })
  const delisting = delist(work, allTasks, readings)
  const stats = {
    responses: usable.length,
    unreadable: readings.length - usable.length,
    product_records: totals.products,
    observations_added: totals.observations,
    delisted: delisting.delisted,
    delist_held: delisting.held,
    parse_yield_bps: parsed.total === 0 ? BPS : Math.floor((parsed.good * BPS) / parsed.total),
    hidden_prices: parsed.hidden,
  }
  work.deps.log.info('extract_done', { retailer: work.retailer.slug, ...stats })
  return { status: 'succeeded', stats }
}

export function createExtractStage(deps: ExtractDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    // A hand-entered file is imported, not parsed here (P0.4).
    if (retailer.acquireMode !== 'api') return { status: 'succeeded', stats: { responses: 0 } }
    const scope = { retailerId: retailer.id, categoryId: run.categoryId }
    return extract({ deps, context, retailer, runId: run.id, scope })
  }
}
