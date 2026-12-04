import { type SnapshotStore, SnapshotIntegrityError } from '@/acquire/snapshot-store'
import { type Db, writeTransaction } from '@/db/connection'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository, type ProductScope } from '@/db/repositories/products'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { extractProductPage, FF_PRODUCT_EXTRACTOR_VERSION, type FleetFarmProduct } from '@/extract/fleetfarm/product-page'
import type { Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'

/**
 * Turns the product pages a run read from a retailer's own site into products
 * and price observations. Every page is read and checked first; only when
 * enough of them still carry product data is anything written, so a site that
 * changed its pages cannot fill the database with empty products. Running it
 * twice writes nothing new.
 */

export type DirectExtractDeps = Readonly<{
  db: Db
  snapshots: SnapshotStore
  /** Below this share of pages that carry product data, the parser is taken to no longer fit the pages. */
  minProductDataBps: number
  now: () => number
  log: Logger
}>

const BPS = 10_000
const SOURCE = 'fleetfarm:product_page'

type Reading = Readonly<{ task: FetchTask; snapshotId: number; product: FleetFarmProduct }> | Readonly<{ task: FetchTask; code: string }>

type Work = Readonly<{ deps: DirectExtractDeps; context: StageContext; retailer: Retailer; runId: number; scope: ProductScope }>

const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })

/** One page read; a page the parser cannot cope with counts as unreadable, and costs only itself. An archive that fails its check stops the step. */
function read(work: Work, task: FetchTask): Reading {
  const snapshot = task.snapshotId === null ? null : createSnapshotRepository(work.deps.db).findById(task.snapshotId)
  if (snapshot === null) return { task, code: 'snapshot_missing' }
  const body = work.deps.snapshots.read(snapshot)
  try {
    const page = extractProductPage(body, task.url)
    return page.ok ? { task, snapshotId: snapshot.id, product: page.value } : { task, code: page.code }
  } catch (error) {
    work.deps.log.warn('direct_page_unreadable', { retailer: work.retailer.slug, url: task.url, error: error instanceof Error ? error.name : 'Error' })
    return { task, code: 'parse_error' }
  }
}

const isRead = (reading: Reading): reading is Extract<Reading, { product: FleetFarmProduct }> => 'product' in reading

/** Writes what one page says, in one transaction. Returns whether a new observation was added. */
function write(work: Work, reading: Extract<Reading, { product: FleetFarmProduct }>): boolean {
  const { deps, context, retailer, runId, scope } = work
  const { product, task } = reading
  const seenAt = task.fetchedAt ?? deps.now()
  // Once aborted the job is no longer ours: write nothing.
  if (context.signal.aborted) context.checkpoint()
  return writeTransaction(deps.db, (tx) => {
    const products = createProductRepository(tx)
    // A page that has lost its product data (an item gone in-store only) says nothing of the barcode: what is known stays.
    const known = product.hasProductData ? null : products.findByExternalId(scope.retailerId, product.externalId)
    const written = products.applyDetail(
      scope,
      {
        externalId: product.externalId,
        title: product.title,
        url: product.url,
        brandRaw: product.brandRaw,
        modelRaw: product.modelRaw,
        imageUrl: product.imageUrl,
        rating: product.rating,
        reviewCount: product.reviewCount,
        upc: product.upc ?? known?.upc ?? null,
        rawAttributes: { source: SOURCE, specifications: {}, pack_quantity: null, store_sku: null, upc_raw: product.upcRaw ?? known?.upc ?? null },
      },
      seenAt,
    )
    const outcome = createPriceObservationRepository(tx).record(
      {
        productId: written.id,
        snapshotId: reading.snapshotId,
        extractorVersion: FF_PRODUCT_EXTRACTOR_VERSION,
        jobId: context.job.id,
        pipelineRunId: runId,
        observedAt: seenAt,
        pageKind: 'detail',
        price: product.price,
        // The site's own online price: the page names no store.
        storeId: retailer.storeId,
        zipCode: retailer.storeZip,
      },
      deps.now(),
    )
    return outcome === 'inserted'
  })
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
  const pages = createFetchTaskRepository(work.deps.db)
    .findByRun(work.runId, work.retailer.id)
    .filter((task) => task.kind === 'detail' && task.status === 'done')
  if (pages.length === 0) return failed('nothing_to_extract', 'This run has no product pages read for the retailer')
  const readings = readAll(work, pages)
  if ('status' in readings) return readings
  const usable = readings.filter(isRead)
  const withData = usable.filter((reading) => reading.product.hasProductData).length
  if (withData * BPS < pages.length * work.deps.minProductDataBps) {
    return failed('parser_drift', `Only ${withData} of ${pages.length} product pages carry product data; the pages may have changed`)
  }
  const added = usable.reduce((count, reading, index) => {
    work.context.checkpoint()
    const isNew = write(work, reading)
    work.context.reportProgress(index + 1, usable.length)
    return count + (isNew ? 1 : 0)
  }, 0)
  const stats = {
    pages: pages.length,
    unreadable: readings.length - usable.length,
    product_records: usable.length,
    without_product_data: usable.length - withData,
    priced: usable.filter((reading) => reading.product.price.priceStatus === 'ok').length,
    observations_added: added,
  }
  work.deps.log.info('direct_extract_done', { retailer: work.retailer.slug, ...stats })
  return { status: 'succeeded', stats }
}

export function createDirectExtractStage(deps: DirectExtractDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    if (retailer.acquireMode !== 'direct') return { status: 'succeeded', stats: { pages: 0 } }
    return extract({ deps, context, retailer, runId: run.id, scope: { retailerId: retailer.id, categoryId: run.categoryId } })
  }
}
