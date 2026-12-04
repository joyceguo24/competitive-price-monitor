import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDirectoryReplaySource } from '@/acquire/replay-directory'
import { isNamedStat } from '@/app/runs/labels'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createProductRepository } from '@/db/repositories/products'
import { jobs, priceRecommendations, products } from '@/db/schema'
import { createLogger, silentLogger } from '@/lib/logger'
import type { StageResult } from '@/pipeline/stage'
import { createProviderConnector, createStageHandlers } from '@/pipeline/stages/handlers'
import { createStageHarness, LOWES_STORE, sheetText, type StageHarness } from './stage-helpers'

const REPLAY_DIR = 'tests/fixtures/replay'
/** Home Depot's saved responses: the replay folder holds one folder per retailer, named by its slug. */
const HOME_DEPOT_REPLAY = `${REPLAY_DIR}/homedepot`
const never = new AbortController().signal
/** Every step of a run over the 77-item sheet takes about two seconds alone, and several times that beside the whole suite with coverage on. */
const WHOLE_RUN_TIMEOUT_MS = 30_000
/** Reading the whole made-up sheet (231 rows, each checked on its own) takes about 4 seconds alone, more under coverage on a busy machine. */
const WHOLE_SHEET_TIMEOUT_MS = 20_000

describe('folder replay source', () => {
  it('answers a request from the saved response that was asked the same thing, whatever the store or page size', async () => {
    const source = createDirectoryReplaySource(HOME_DEPOT_REPLAY)
    const listing = await source.fetch({ url: 'serpapi:home_depot?delivery_zip=10451&nao=0&ps=24&q=batteries&store_id=6891' }, never)
    expect(JSON.parse(listing.body).products).toHaveLength(3)
    const product = await source.fetch({ url: 'serpapi:home_depot_product?product_id=100232088&store_id=1' }, never)
    expect(JSON.parse(product.body).product_results.product_id).toBe('100232088')
  })

  it('has no answer for another page, another search or another product', async () => {
    const source = createDirectoryReplaySource(HOME_DEPOT_REPLAY)
    for (const url of [
      'serpapi:home_depot?nao=24&q=batteries',
      'serpapi:home_depot?nao=0&q=AA%20batteries',
      'serpapi:home_depot_product?product_id=1',
    ]) {
      await expect(source.fetch({ url }, never)).rejects.toMatchObject({ code: 'not_found' })
    }
  })
})

describe('stage handlers', () => {
  let harness: StageHarness
  let dataDir: string
  const env = (extra: Record<string, string> = {}) => loadEnv({ DATA_DIR: dataDir, ...extra })

  beforeEach(() => {
    harness = createStageHarness()
    dataDir = mkdtempSync(path.join(tmpdir(), 'pricing-agent-data-'))
  })

  afterEach(() => {
    harness.destroy()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('connects nothing without a key, the data API with one, and saved responses when a replay folder is set', () => {
    expect(createProviderConnector(env(), silentLogger)(harness.homeDepot)).toBeNull()
    const live = createProviderConnector(env({ SERPAPI_KEY: 'test-key' }), silentLogger)(harness.homeDepot)
    expect(live?.minDelayMs).toBe(DEFAULTS.serpApi.minDelayMs)
    expect(live?.fetchAllowance).toBeTypeOf('function')
    const lines: string[] = []
    const log = createLogger((line) => lines.push(line), () => 0)
    const replay = createProviderConnector(env({ SERPAPI_KEY: 'test-key', ACQUIRE_REPLAY_DIR: REPLAY_DIR }), log)(harness.homeDepot)
    expect(replay).toMatchObject({ fetchAllowance: null, minDelayMs: 0 })
    expect(lines.join('')).toContain('acquire_replay_mode')
    // The delay is for saved responses alone: it never changes the pace of a live call.
    expect(createProviderConnector(env({ SERPAPI_KEY: 'test-key', ACQUIRE_REPLAY_DELAY_MS: '250' }), silentLogger)(harness.homeDepot)?.minDelayMs).toBe(DEFAULTS.serpApi.minDelayMs)
  })

  it('holds each saved response back for the delay asked for, and gives up the wait when told to stop', async () => {
    const delayMs = 60
    const request = { url: 'serpapi:home_depot?delivery_zip=10451&ps=24&q=batteries&store_id=6891' }
    const delayed = createProviderConnector(env({ ACQUIRE_REPLAY_DIR: REPLAY_DIR, ACQUIRE_REPLAY_DELAY_MS: String(delayMs) }), silentLogger)(harness.homeDepot)
    const startedAt = performance.now()
    const response = await delayed?.source.fetch(request, new AbortController().signal)
    // Timers may fire a millisecond early.
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(delayMs - 5)
    expect(response?.httpStatus).toBe(200)

    const stop = new AbortController()
    const waiting = delayed?.source.fetch(request, stop.signal)
    stop.abort()
    await expect(waiting).rejects.toThrow()

    const immediate = createProviderConnector(env({ ACQUIRE_REPLAY_DIR: REPLAY_DIR }), silentLogger)(harness.homeDepot)
    const immediateStart = performance.now()
    await immediate?.source.fetch(request, new AbortController().signal)
    expect(performance.now() - immediateStart).toBeLessThan(delayMs - 5)
  })

  it('never paces faster than the default, even if a retailer asks to', () => {
    const impatient = { ...harness.homeDepot, pacing: { schema_version: 1 as const, min_delay_ms: 10, max_pages_per_query: 5 } }
    const patient = { ...harness.homeDepot, pacing: { schema_version: 1 as const, min_delay_ms: 9_000, max_pages_per_query: 5 } }
    const connect = createProviderConnector(env({ SERPAPI_KEY: 'test-key' }), silentLogger)
    expect(connect(impatient)?.minDelayMs).toBe(DEFAULTS.serpApi.minDelayMs)
    expect(connect(patient)?.minDelayMs).toBe(9_000)
  })

  it('collects and parses Home Depot from the replay folder, into the raw archive under the data folder', async () => {
    const handlers = createStageHandlers({ db: harness.database.db, env: env({ ACQUIRE_REPLAY_DIR: REPLAY_DIR }), log: silentLogger, now: harness.now })
    const acquireJob = harness.startJob('acquire')
    expect(await handlers.acquire(harness.context(acquireJob))).toMatchObject({
      status: 'succeeded',
      stats: { calls: 4, listing_pages: 1, product_calls: 3, products_seen: 3 },
    })
    const extractJob = harness.jobOf(acquireJob.pipelineRunId, 'extract')
    expect(await handlers.extract(harness.context(extractJob))).toMatchObject({ status: 'succeeded', stats: { observations_added: 6 } })
    const rows = harness.database.db.select().from(products).all()
    expect(rows.map((row) => row.brandRaw).sort()).toEqual(['Duracell', 'Energizer', 'HDX'])
    expect(createProductRepository(harness.database.db).findByExternalId(harness.homeDepot.id, '100232088')?.upc).toBe('00039800068194')
  })

  it("reads the hand-entered retailer's price sheets from the data folder, without a key or a call", async () => {
    harness.setStore(harness.lowes, LOWES_STORE)
    mkdirSync(path.join(dataDir, 'import', 'lowes'), { recursive: true })
    writeFileSync(path.join(dataDir, 'import', 'lowes', 'week-1.csv'), sheetText([{ item_number: '1001' }, { item_number: '1002', price: 'x' }]))
    const handlers = createStageHandlers({ db: harness.database.db, env: env(), log: silentLogger, now: harness.now })
    const lowesJob = harness.startJob('acquire', harness.lowes)
    expect(await handlers.acquire(harness.context(lowesJob))).toMatchObject({ status: 'succeeded', stats: { files_new: 1 } })
    const extractJob = harness.jobOf(lowesJob.pipelineRunId, 'extract', harness.lowes)
    expect(await handlers.extract(harness.context(extractJob))).toMatchObject({
      status: 'partial',
      errorCode: 'rows_rejected',
      stats: { rows_imported: 1, rows_rejected: 1 },
    })
    expect(createProductRepository(harness.database.db).findByExternalId(harness.lowes.id, '1001')?.isSimulated).toBe(false)
  })

  it('reads only the made-up sheet when LOWES_IMPORT_SOURCE is simulated', async () => {
    mkdirSync(path.join(dataDir, 'simulated'), { recursive: true })
    copyFileSync('data/simulated/lowes-batteries-simulated.csv', path.join(dataDir, 'simulated', 'lowes-batteries-simulated.csv'))
    // The sheet's newest prices are dated three days after the clock starts.
    harness.advance(4 * 24 * 60 * 60 * 1000)
    const handlers = createStageHandlers({ db: harness.database.db, env: env({ LOWES_IMPORT_SOURCE: 'simulated' }), log: silentLogger, now: harness.now })
    const lowesJob = harness.startJob('acquire', harness.lowes)
    expect(await handlers.acquire(harness.context(lowesJob))).toMatchObject({ status: 'succeeded', stats: { files_new: 1 } })
    const extractJob = harness.jobOf(lowesJob.pipelineRunId, 'extract', harness.lowes)
    expect(await handlers.extract(harness.context(extractJob))).toMatchObject({ status: 'succeeded', stats: { rows_imported: 231 } })
  }, WHOLE_SHEET_TIMEOUT_MS)

  it('keeps a collect job that names no retailer as a placeholder, and runs every later step for real', async () => {
    const handlers = createStageHandlers({ db: harness.database.db, env: env(), log: silentLogger, now: harness.now })
    const job = harness.startJob('acquire')
    const ticks = { ticks: DEFAULTS.worker.noopStage.ticks }
    expect(await handlers.acquire(harness.context({ ...job, retailerId: null }))).toEqual({ status: 'succeeded', stats: ticks })
    expect(await handlers.extract(harness.context({ ...job, retailerId: null }))).toEqual({ status: 'succeeded', stats: ticks })
    // With no products there is nothing to pair, cost, compare or recommend, and none of them calls anything.
    expect(await handlers.match(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { pairs: 0, our_products: 0, their_products: 0 } })
    expect(await handlers.simulate_costs(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, costs_generated: 0 } })
    expect(await handlers.compare(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, competitors: 1, compared: 0 } })
    expect(await handlers.recommend(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, strategies: 2, recommendations: 0 } })
    expect(Object.keys(handlers).sort()).toEqual(['acquire', 'compare', 'extract', 'match', 'normalize', 'recommend', 'simulate_costs'])
  })

  it('prices the made-up sheet against the replayed competitor through every step of a run', async () => {
    mkdirSync(path.join(dataDir, 'simulated'), { recursive: true })
    copyFileSync('data/simulated/lowes-batteries-simulated.csv', path.join(dataDir, 'simulated', 'lowes-batteries-simulated.csv'))
    // The sheet's newest prices are dated three days after the clock starts; four days on they are in the past and fresh.
    harness.advance(4 * 24 * 60 * 60 * 1000)
    const { db } = harness.database
    const handlers = createStageHandlers({ db, env: env({ LOWES_IMPORT_SOURCE: 'simulated', ACQUIRE_REPLAY_DIR: REPLAY_DIR }), log: silentLogger, now: harness.now })
    const first = harness.startJob('acquire', harness.lowes)
    const run = first.pipelineRunId
    // Every figure a job reports is printed on the run's page: each one is collected here, to check below that it has a name there.
    const reported = new Set<string>()
    const noted = (result: StageResult): StageResult => {
      Object.keys(result.stats ?? {}).forEach((key) => reported.add(key))
      return result
    }
    for (const retailer of [harness.lowes, harness.homeDepot]) {
      for (const stage of ['acquire', 'extract', 'normalize'] as const) {
        expect(noted(await handlers[stage](harness.context(harness.jobOf(run, stage, retailer)))).status, `${stage} ${retailer.slug}`).toBe('succeeded')
      }
    }
    expect(noted(await handlers.match(harness.context(harness.jobOf(run, 'match'))))).toMatchObject({ status: 'succeeded' })

    // Each of the last three steps builds on the one before it, and looks at how that one ended: the job is ended as the worker would end it.
    const work = async (stage: 'simulate_costs' | 'compare' | 'recommend') => {
      const job = harness.jobOf(run, stage)
      const result = noted(await handlers[stage](harness.context(job)))
      db.update(jobs).set({ status: result.status }).where(eq(jobs.id, job.id)).run()
      return result
    }
    const costs = await work('simulate_costs')
    const compared = await work('compare')
    const recommended = await work('recommend')

    // All ten jobs reported something, and the run page has a name for each figure.
    expect(reported.size).toBeGreaterThan(60)
    expect([...reported].filter((key) => !isNamedStat(key)), 'figures the run page has no name for').toEqual([])

    const priced = costs.stats?.priced_products ?? 0
    // The sheet holds 77 items, each at three dates.
    expect(priced).toBe(77)
    expect(costs).toMatchObject({ status: 'succeeded', stats: { costs_generated: priced, costs_loaded: priced, without_price: 0 } })
    expect(readFileSync(path.join(dataDir, 'simulated', 'costs.batteries.csv'), 'utf8').trimEnd().split('\n')).toHaveLength(priced + 1)
    expect(compared).toMatchObject({ status: 'succeeded', stats: { priced_products: priced, competitors: 1 } })
    // The replay folder holds three competitor products: at least one of ours finds its match among them.
    expect(compared.stats?.compared).toBeGreaterThan(0)
    expect(recommended).toMatchObject({ status: 'succeeded', stats: { priced_products: priced, strategies: 2, recommendations: priced * 2 } })
    expect((recommended.stats?.price_decreases ?? 0) + (recommended.stats?.price_increases ?? 0)).toBeGreaterThan(0)
    const kpis = createPipelineRunRepository(db).findKpis(run)
    expect(kpis).toMatchObject({ simulated_products: priced, as_of: harness.now() })
    expect(kpis?.competitors[0]).toMatchObject({ retailer_id: harness.homeDepot.id, in_scope_products: priced })
    expect(kpis?.strategies).toHaveLength(2)
    // Exit criterion 5: no recommendation leaves a price below its margin floor (15% on price).
    const rows = db.select().from(priceRecommendations).all()
    expect(rows).toHaveLength(priced * 2)
    for (const row of rows) expect((row.recommendedPriceCents ?? 0) * 85, `product ${row.productId}`).toBeGreaterThanOrEqual((row.unitCostCents ?? 0) * 100)
  }, WHOLE_RUN_TIMEOUT_MS)

  it('gives the match stage an adjudicator that calls nothing without a client, and says so when a key is set', async () => {
    const lines: Record<string, unknown>[] = []
    const log = createLogger((line) => void lines.push(JSON.parse(line) as Record<string, unknown>))
    createStageHandlers({ db: harness.database.db, env: env(), log })
    expect(lines).toEqual([])
    createStageHandlers({ db: harness.database.db, env: env({ ANTHROPIC_API_KEY: 'test-anthropic-key' }), log })
    expect(lines).toMatchObject([{ event: 'adjudicator_not_connected', level: 'warn' }])
    expect(JSON.stringify(lines)).not.toContain('test-anthropic-key')
    // With a client there is nothing to warn about.
    createStageHandlers({ db: harness.database.db, env: env({ ANTHROPIC_API_KEY: 'test-anthropic-key' }), log, llmClient: async () => ({ stopReason: 'end_turn', parsed: null, inputTokens: 0, outputTokens: 0 }) })
    expect(lines).toHaveLength(1)
  })

  it('normalizes products for both retailers, whichever way their prices arrive', async () => {
    const handlers = createStageHandlers({ db: harness.database.db, env: env(), log: silentLogger })
    const job = harness.startJob('normalize')
    expect(await handlers.normalize(harness.context(job))).toMatchObject({ status: 'succeeded', stats: { products: 0, written: 0 } })
    const lowesJob = harness.jobOf(job.pipelineRunId, 'normalize', harness.lowes)
    expect(await handlers.normalize(harness.context(lowesJob))).toMatchObject({ status: 'succeeded', stats: { products: 0 } })
  })

  it('fails Home Depot collection plainly when no key is set', async () => {
    const handlers = createStageHandlers({ db: harness.database.db, env: env(), log: silentLogger })
    const job = harness.startJob('acquire')
    expect(await handlers.acquire(harness.context(job))).toEqual({
      status: 'failed',
      errorCode: 'missing_api_key',
      errorDetail: 'SERPAPI_KEY is not set, so nothing can be collected',
    })
  })
})
