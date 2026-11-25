import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createDirectoryReplaySource } from '@/acquire/replay-directory'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { createProductRepository } from '@/db/repositories/products'
import { products } from '@/db/schema'
import { createLogger, silentLogger } from '@/lib/logger'
import { createProviderConnector, createStageHandlers } from '@/pipeline/stages/handlers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const REPLAY_DIR = 'tests/fixtures/replay/homedepot'
const never = new AbortController().signal

describe('folder replay source', () => {
  it('answers a request from the saved response that was asked the same thing, whatever the store or page size', async () => {
    const source = createDirectoryReplaySource(REPLAY_DIR)
    const listing = await source.fetch({ url: 'serpapi:home_depot?delivery_zip=10451&nao=0&ps=24&q=batteries&store_id=6891' }, never)
    expect(JSON.parse(listing.body).products).toHaveLength(3)
    const product = await source.fetch({ url: 'serpapi:home_depot_product?product_id=100232088&store_id=1' }, never)
    expect(JSON.parse(product.body).product_results.product_id).toBe('100232088')
  })

  it('has no answer for another page, another search or another product', async () => {
    const source = createDirectoryReplaySource(REPLAY_DIR)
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

  it("keeps the hand-entered retailer's steps as placeholders, and the later steps too", async () => {
    const handlers = createStageHandlers({ db: harness.database.db, env: env(), log: silentLogger })
    const lowesJob = harness.startJob('acquire', harness.lowes)
    const ticks = { ticks: DEFAULTS.worker.noopStage.ticks }
    expect(await handlers.acquire(harness.context(lowesJob))).toEqual({ status: 'succeeded', stats: ticks })
    expect(await handlers.extract(harness.context(harness.jobOf(lowesJob.pipelineRunId, 'extract', harness.lowes)))).toEqual({
      status: 'succeeded',
      stats: ticks,
    })
    expect(Object.keys(handlers).sort()).toEqual(['acquire', 'compare', 'extract', 'match', 'normalize', 'recommend', 'simulate_costs'])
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
