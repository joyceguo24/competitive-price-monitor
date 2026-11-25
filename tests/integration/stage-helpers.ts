import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createReplaySource, type ReplayAnswer, type ReplaySource } from '@/acquire/replay-source'
import { createSnapshotStore, type SnapshotStore } from '@/acquire/snapshot-store'
import { DEFAULTS } from '@/config/defaults'
import { parseRequestSpec } from '@/core/sources/serpapi-request'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { cancelRun, startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { silentLogger } from '@/lib/logger'
import type { AcquireDeps, AcquireLimits } from '@/pipeline/stages/acquire'
import type { ExtractDeps } from '@/pipeline/stages/extract'
import type { ImportDeps } from '@/pipeline/stages/import-settings'
import type { AcquireProvider } from '@/pipeline/stages/provider'
import type { StageContext } from '@/pipeline/stage'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

/** Builders for responses in the provider's shape, and a harness that runs a stage without a worker. */

export const STORE_ID = '6891'
export const STORE_NAME = 'Bronx Terminal'
export const PAGE_SIZE = 24
export const MIN_DELAY_MS = 2_000
const HOUR_MS = 60 * 60 * 1000
const TEST_PLAN_INDEX = 99

export const productIds = (count: number, from = 0): readonly string[] =>
  Array.from({ length: count }, (_, index) => String(100_000 + from + index))

export type PageOptions = Readonly<{
  offset: number
  total: number
  ids: readonly string[]
  storeId?: string | null
  storeName?: string
  titles?: Readonly<Record<string, string>>
  /** Change the raw products before the page is written out. */
  mangle?: (products: Record<string, unknown>[]) => void
}>

const priceOf = (id: string): number => Number((5 + (Number(id) % 10) + 0.97).toFixed(2))

export function listingBody(options: PageOptions): string {
  const products: Record<string, unknown>[] = options.ids.map((id, index) => ({
    position: index + 1,
    product_id: id,
    title: options.titles?.[id] ?? `AA Batteries (${id})`,
    link: `https://www.homedepot.com/p/battery-${id}/${id}?source=search`,
    brand: 'Energizer',
    model_number: `M-${id}`,
    price: priceOf(id),
    rating: 4.5,
    reviews: 120,
    thumbnails: [[`https://images.test/${id}_100.jpg`, `https://images.test/${id}_1000.jpg`]],
    pickup: { quantity: 12, store_name: STORE_NAME, distance: 0 },
  }))
  options.mangle?.(products)
  // The real next link steps by a full page even when a page holds fewer products.
  const next = options.offset + PAGE_SIZE
  const storeId = options.storeId === undefined ? STORE_ID : options.storeId
  return JSON.stringify({
    search_metadata: { status: 'Success' },
    search_information: {
      total_results: options.total,
      ...(storeId === null ? {} : { store_id: storeId }),
      store_name: options.storeName ?? STORE_NAME,
    },
    products,
    pagination: next < options.total ? { current: 1, next: `https://www.homedepot.com/b/N-5yc1v/Ntt-batteries?Nao=${next}` } : { current: 1 },
  })
}

/** What the provider answers when a search ran and matched nothing, as for a page past the end. */
export const noResultsBody = (): string =>
  JSON.stringify({
    search_metadata: { status: 'Success' },
    search_parameters: { engine: 'home_depot', store_id: STORE_ID },
    error: "Home Depot hasn't returned any results for this query.",
  })

export type DetailOptions = Readonly<{ storeId?: string; storeName?: string; title?: string }>

export function detailBody(id: string, options: DetailOptions = {}): string {
  return JSON.stringify({
    search_metadata: { status: 'Success' },
    search_parameters: { engine: 'home_depot_product', product_id: id, store_id: options.storeId ?? STORE_ID },
    product_results: {
      product_id: id,
      title: options.title ?? `AA Batteries (${id}) full title`,
      link: `https://www.homedepot.com/p/battery-${id}/${id}`,
      upc: '039800068194',
      model_number: `M-${id}`,
      store_sku_number: `9${id}`,
      price: priceOf(id),
      package_quantity: 8,
      brand: { name: 'Energizer' },
      images: [[`https://images.test/${id}_detail.jpg`]],
      specifications: [{ key: 'Details', value: [{ name: 'Battery Size', value: 'AA' }] }],
      fulfillment: { quantity: 30, store: options.storeName ?? STORE_NAME },
    },
  })
}

export type Override = (request: Readonly<{ kind: 'listing' | 'detail'; offset: number; productId: string | null; url: string }>, timesAsked: number) => ReplayAnswer | undefined

/** A source that serves a made-up catalog page by page, with optional overrides for single requests. */
export function catalogSource(ids: readonly string[], override: Override = () => undefined, total = ids.length): ReplaySource {
  return createReplaySource((request, timesAsked) => {
    const { engine, params } = parseRequestSpec(request.url)
    const offset = Number(params.nao ?? '0')
    const described = { kind: engine === 'home_depot' ? ('listing' as const) : ('detail' as const), offset, productId: params.product_id ?? null, url: request.url }
    const overridden = override(described, timesAsked)
    if (overridden !== undefined) return overridden
    if (described.kind === 'detail') return detailBody(params.product_id)
    return listingBody({ offset, total, ids: ids.slice(offset, offset + PAGE_SIZE) })
  })
}

export const SHEET_COLUMNS = [
  'observed_date',
  'store_number',
  'item_number',
  'product_url',
  'title',
  'brand',
  'model_number',
  'upc',
  'price',
  'was_price',
  'in_stock',
] as const
export type SheetCells = Partial<Record<(typeof SHEET_COLUMNS)[number], string>>
export const LOWES_STORE = '1234'

/** A price sheet as a person would save it: the template's header, then one line per row. */
export function sheetText(rows: readonly SheetCells[]): string {
  const lines = rows.map((cells) => {
    const item = cells.item_number ?? '5001234'
    const filled: Required<SheetCells> = {
      observed_date: '2026-11-17',
      store_number: LOWES_STORE,
      item_number: item,
      product_url: `https://www.lowes.com/pd/battery/${item}`,
      title: `Battery ${item}`,
      brand: 'Energizer',
      model_number: `M-${item}`,
      upc: '',
      price: '16.98',
      was_price: '',
      in_stock: 'yes',
      ...cells,
    }
    return SHEET_COLUMNS.map((column) => filled[column]).join(',')
  })
  return [SHEET_COLUMNS.join(','), ...lines].join('\n')
}

export const TEST_LIMITS: AcquireLimits = {
  monthlyBudget: 250,
  hourlyLimit: 50,
  pageSize: PAGE_SIZE,
  maxPagesPerQuery: 25,
  estimatedPagesPerQuery: 1,
  maxDetailCallsPerRun: 5,
  minDoneRatioBps: 9_000,
  maxFailedPagesInRow: 3,
  maxFailedDetailCallsInRow: 3,
  softJobLimitMs: 20 * 60 * 1000,
}

export type AcquireOverrides = Partial<Omit<AcquireDeps, 'limits'>> &
  Readonly<{ limits?: Partial<AcquireLimits>; provider?: Partial<AcquireProvider> }>

export type ContextOptions = Readonly<{ checkpoint?: () => void; signal?: AbortSignal }>

export type StageHarness = Readonly<{
  database: TestDatabase
  snapshots: SnapshotStore
  homeDepot: Retailer
  lowes: Retailer
  now: () => number
  /** Moves the clock, by default far enough that earlier calls leave the hourly window. */
  advance: (ms?: number) => void
  waits: readonly number[]
  /** Starts a run and returns one of its jobs. */
  startJob: (stage: Job['stage'], retailer?: Retailer) => Job
  /** The same stage's job in an existing run. */
  jobOf: (runId: number, stage: Job['stage'], retailer?: Retailer) => Job
  /** Ends a run so the next one can start. */
  endRun: (runId: number) => void
  context: (job: Job, options?: ContextOptions) => StageContext
  acquireDeps: (source: ReplaySource, overrides?: AcquireOverrides) => AcquireDeps
  extractDeps: (overrides?: Partial<ExtractDeps>) => ExtractDeps
  /** Where the raw archive keeps its files. */
  rawDirectory: string
  /** A throwaway data folder: price sheets are read from `import/<retailer>/` under it. */
  dataDir: string
  /** Saves a file under the data folder, by default into the Lowe's import folder. Returns its path. */
  writeSheet: (name: string, content: string | Uint8Array, folder?: string) => string
  /** Sets the store a retailer's prices are read at, as the seed does from the environment file. */
  setStore: (retailer: Retailer, storeId: string | null) => void
  importDeps: (overrides?: Partial<ImportDeps>) => ImportDeps
  destroy: () => void
}>

export function createStageHarness(): StageHarness {
  const database = createTestDatabase()
  seedDatabase(database.db, FIXED_NOW)
  const rawDirectory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-raw-'))
  const dataDir = mkdtempSync(path.join(tmpdir(), 'pricing-agent-data-'))
  const snapshots = createSnapshotStore(rawDirectory)
  const retailers = createRetailerRepository(database.db)
  const homeDepot = retailers.findBySlug('homedepot') as Retailer
  const lowes = retailers.findBySlug('lowes') as Retailer
  const waits: number[] = []
  let time = FIXED_NOW
  const now = () => time
  // A run queues its jobs one at a time; the tests want a particular one now.
  const jobOf = (runId: number, stage: Job['stage'], retailer: Retailer = homeDepot): Job => {
    const jobs = createJobRepository(database.db)
    const existing = jobs.findByRun(runId).find((job) => job.stage === stage && job.retailerId === retailer.id)
    return existing ?? jobs.enqueue({ pipelineRunId: runId, stage, retailerId: retailer.id, planIndex: TEST_PLAN_INDEX }, time)
  }

  return Object.freeze({
    database,
    snapshots,
    homeDepot,
    lowes,
    now,
    advance: (ms = 2 * HOUR_MS) => {
      time += ms
    },
    waits,
    jobOf,
    startJob: (stage, retailer = homeDepot) => jobOf(startRun(database.db, 'batteries', time).id, stage, retailer),
    endRun: (runId) => void cancelRun(database.db, runId, time),
    context: (job, options = {}) => ({
      job,
      checkpoint: options.checkpoint ?? (() => undefined),
      reportProgress: () => undefined,
      signal: options.signal ?? new AbortController().signal,
    }),
    acquireDeps: (source, overrides = {}) => {
      const { limits, provider, ...rest } = overrides
      return {
        db: database.db,
        snapshots,
        connect: () => ({ source, fetchAllowance: null, minDelayMs: MIN_DELAY_MS, ...provider }),
        now,
        sleep: async (ms) => void waits.push(ms),
        log: silentLogger,
        ...rest,
        limits: { ...TEST_LIMITS, ...limits },
      }
    },
    extractDeps: (overrides = {}) => ({
      db: database.db,
      snapshots,
      minParseYieldBps: 9_000,
      maxHiddenPriceBps: 5_000,
      maxStockElsewhereBps: 5_000,
      minStockSample: 5,
      // Most tests delist one of a handful of products; the cap has its own test.
      maxDelistShareBps: 10_000,
      pageSize: PAGE_SIZE,
      now,
      log: silentLogger,
      ...overrides,
    }),
    rawDirectory,
    dataDir,
    writeSheet: (name, content, folder = 'import/lowes') => {
      const target = path.join(dataDir, folder, name)
      mkdirSync(path.dirname(target), { recursive: true })
      writeFileSync(target, content)
      return target
    },
    setStore: (retailer, storeId) => void database.sqlite.prepare('update retailers set store_id = ? where id = ?').run(storeId, retailer.id),
    importDeps: (overrides = {}) => ({
      db: database.db,
      snapshots,
      dataDir,
      source: 'folder',
      settings: DEFAULTS.priceSheet,
      now,
      log: silentLogger,
      ...overrides,
    }),
    destroy: () => {
      database.destroy()
      rmSync(rawDirectory, { recursive: true, force: true })
      rmSync(dataDir, { recursive: true, force: true })
    },
  })
}
