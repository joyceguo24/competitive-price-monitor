import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createReplaySource } from '@/acquire/replay-source'
import { SourceError } from '@/acquire/source'
import { parseRequestSpec } from '@/core/sources/serpapi-request'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { startRun } from '@/db/run-control'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { createAcquireStage } from '@/pipeline/stages/acquire'
import { StageInterrupt } from '@/pipeline/stage'
import {
  catalogSource,
  createStageHarness,
  detailBody,
  listingBody,
  MIN_DELAY_MS,
  noResultsBody,
  productIds,
  type StageHarness,
  STORE_ID,
} from './stage-helpers'

const MINUTE_MS = 60_000

describe('acquire stage', () => {
  let harness: StageHarness
  const tasks = (runId: number) => createFetchTaskRepository(harness.database.db).findByRun(runId, harness.homeDepot.id)
  const count = (runId: number, status: string) => tasks(runId).filter((task) => task.status === status).length

  beforeEach(() => {
    harness = createStageHarness()
  })

  afterEach(() => harness.destroy())

  it('collects every page of the search, then product calls up to the cap, each pinned to the store', async () => {
    const source = catalogSource(productIds(60))
    const job = harness.startJob('acquire')
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({
      status: 'succeeded',
      stats: { calls: 8, tasks: 8, tasks_done: 8, listing_pages: 3, product_calls: 5, products_seen: 60 },
    })
    const requests = source.requests().map((url) => parseRequestSpec(url))
    expect(requests.map((request) => request.params.nao ?? request.params.product_id)).toEqual([
      '0', '24', '48', '100000', '100001', '100002', '100003', '100004',
    ])
    expect(requests.every((request) => request.params.store_id === STORE_ID && request.params.delivery_zip === '10451')).toBe(true)
    expect(source.requests().join(' ')).not.toMatch(/api_key/)
  })

  it('archives every response with the store it reported, before marking the call done', async () => {
    const job = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(30))))(harness.context(job))
    const snapshots = createSnapshotRepository(harness.database.db)
    const done = tasks(job.pipelineRunId)
    expect(done).toHaveLength(7)
    done.forEach((task) => {
      const snapshot = snapshots.findById(task.snapshotId ?? 0)
      expect(task).toMatchObject({ status: 'done', httpStatus: 200, jobId: job.id, attempts: 1, fetchedAt: harness.now() })
      expect(snapshot).toMatchObject({ storeIdSeen: STORE_ID, kind: task.kind, url: task.url, captureMode: 'api' })
      expect(harness.snapshots.read(snapshot as NonNullable<typeof snapshot>)).toContain('"Success"')
    })
  })

  it('leaves at least the minimum gap between calls', async () => {
    const job = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(30))))(harness.context(job))
    expect(harness.waits).toEqual(Array.from({ length: 6 }, () => MIN_DELAY_MS))
  })

  it('resumes an interrupted run without repeating a call', async () => {
    const job = harness.startJob('acquire')
    let isStopping = false
    const first = catalogSource(productIds(60), () => {
      if (first.requests().length === 3) isStopping = true
      return undefined
    })
    const checkpoint = () => {
      if (isStopping) throw new StageInterrupt('shutdown')
    }
    await expect(createAcquireStage(harness.acquireDeps(first))(harness.context(job, { checkpoint }))).rejects.toBeInstanceOf(StageInterrupt)
    expect(first.requests()).toHaveLength(3)

    const second = catalogSource(productIds(60))
    const result = await createAcquireStage(harness.acquireDeps(second))(harness.context(job))
    expect(result).toMatchObject({ status: 'succeeded', stats: { calls: 5, tasks: 8, tasks_done: 8, products_seen: 60 } })
    expect(second.requests().filter((url) => first.requests().includes(url))).toEqual([])
    expect(new Set([...first.requests(), ...second.requests()]).size).toBe(8)
  })

  it('writes nothing once the job is aborted, even with a response in hand', async () => {
    const job = harness.startJob('acquire')
    const controller = new AbortController()
    const source = catalogSource(productIds(60), (request) => {
      if (request.offset === 24) controller.abort()
      return undefined
    })
    const checkpoint = () => {
      if (controller.signal.aborted) throw new StageInterrupt('cancel')
    }
    const run = createAcquireStage(harness.acquireDeps(source))(harness.context(job, { checkpoint, signal: controller.signal }))
    await expect(run).rejects.toBeInstanceOf(StageInterrupt)
    expect(count(job.pipelineRunId, 'done')).toBe(1)
    expect(count(job.pipelineRunId, 'pending')).toBe(1)
  })

  it('stops as budget_exhausted when the provider reports the quota is used up, and calls nothing more', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) =>
      request.offset === 24 ? new SourceError('quota', 'Your account has run out of searches.', 429) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted' })
    expect(source.requests()).toHaveLength(2)
    const pending = tasks(job.pipelineRunId).find((task) => task.status === 'pending')
    expect(pending).toMatchObject({ outcomeCode: 'quota', httpStatus: 429, attempts: 1 })
  })

  it('treats the hourly ceiling the same way', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10), () => new SourceError('rate_limited', 'Hourly limit', 429))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted' })
    expect(source.requests()).toHaveLength(1)
  })

  it('refuses to start when the estimate exceeds what is left this month, without a single call', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60))
    const deps = harness.acquireDeps(source, { limits: { monthlyBudget: 19, estimatedPagesPerQuery: 20 } })
    const result = await createAcquireStage(deps)(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted', errorDetail: 'About 20 call(s) are needed and 19 are left' })
    expect(source.requests()).toHaveLength(0)
  })

  it("refuses to start when the provider's own count is lower than ours", async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60))
    const provider = { fetchAllowance: async () => ({ searchesLeft: 0, hourlyLeft: null }) }
    const result = await createAcquireStage(harness.acquireDeps(source, { provider }))(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted' })
    expect(source.requests()).toHaveLength(0)
  })

  it('stops as budget_exhausted the moment its own count reaches the monthly budget', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60))
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { monthlyBudget: 2 } }))(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted' })
    expect(source.requests()).toHaveLength(2)
  })

  it('counts calls from earlier runs this month against the budget', async () => {
    const first = harness.startJob('acquire')
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(30))))(harness.context(first))
    harness.endRun(first.pipelineRunId)
    harness.advance()
    const second = harness.startJob('acquire')
    const source = catalogSource(productIds(30))
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { monthlyBudget: 8 } }))(harness.context(second))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'budget_exhausted' })
    expect(source.requests()).toHaveLength(1)
  })

  it('carries on with our own count when the account cannot be asked', async () => {
    const job = harness.startJob('acquire')
    const provider = {
      fetchAllowance: async () => {
        throw new SourceError('transient', 'timeout')
      },
    }
    const result = await createAcquireStage(harness.acquireDeps(catalogSource(productIds(10)), { provider }))(harness.context(job))
    expect(result.status).toBe('succeeded')
  })

  it('stops as wrong_store when a search page comes back for another store, keeps the evidence, and calls nothing more', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) =>
      request.offset === 24 ? listingBody({ offset: 24, total: 60, ids: productIds(24, 24), storeId: '2414', storeName: 'Bangor' }) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({
      status: 'failed',
      errorCode: 'wrong_store',
      errorDetail: 'A response came back for store 2414 (Bangor), not store 6891',
    })
    expect(source.requests()).toHaveLength(2)
    const failed = tasks(job.pipelineRunId).find((task) => task.status === 'failed')
    expect(failed).toMatchObject({ outcomeCode: 'wrong_store', httpStatus: 200 })
    expect(createSnapshotRepository(harness.database.db).findById(failed?.snapshotId ?? 0)).toMatchObject({ storeIdSeen: '2414' })
  })

  it('stops as wrong_store when a response names no store, or a product response echoes another store', async () => {
    const unnamed = harness.startJob('acquire')
    const noStore = catalogSource(productIds(5), (request) =>
      request.kind === 'listing' ? listingBody({ offset: 0, total: 5, ids: productIds(5), storeId: null }) : undefined,
    )
    expect(await createAcquireStage(harness.acquireDeps(noStore))(harness.context(unnamed))).toMatchObject({ errorCode: 'wrong_store' })
    harness.endRun(unnamed.pipelineRunId)

    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(5), (request) => (request.productId === '100001' ? detailBody('100001', { storeId: '2414' }) : undefined))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({
      status: 'failed',
      errorCode: 'wrong_store',
      errorDetail: 'A response came back for store 2414 (no name), not store 6891',
    })
    expect(source.requests()).toHaveLength(3)
  })

  it('carries on when a product is stocked only at a nearby store: that is not a wrong store', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(5), (request) =>
      request.productId === '100001' ? detailBody('100001', { storeName: 'Midtown Manhattan (Relo 6177)' }) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'succeeded', stats: { tasks: 6, tasks_done: 6, product_calls: 5 } })
  })

  it('treats a page past the end that matched nothing as the end of the search', async () => {
    const job = harness.startJob('acquire')
    // The search says 50 results but hands out only 48.
    const source = catalogSource(productIds(48), (request) => (request.offset === 48 ? noResultsBody() : undefined), 50)
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(result).toMatchObject({ status: 'succeeded', stats: { listing_pages: 3, listing_pages_expected: 3, products_seen: 48 } })
    expect(tasks(job.pipelineRunId).every((task) => task.status === 'done' && task.snapshotId !== null)).toBe(true)
  })

  it('fails a search whose first page matched nothing', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(5), () => noResultsBody())
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'incomplete' })
    expect(tasks(job.pipelineRunId)).toMatchObject([{ status: 'failed', outcomeCode: 'no_results' }])
  })

  it('gives up on a search after three pages failed in a row, and spends no product call on it', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(480), (request) =>
      request.kind === 'listing' && request.offset > 0 ? new SourceError('provider_error', 'Search failed', 200) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 25 } }))(harness.context(job))
    expect(source.requests().map((url) => parseRequestSpec(url).params.nao)).toEqual(['0', '24', '48', '72'])
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'incomplete', stats: { calls: 4, listing_pages: 1, product_calls: 0 } })
  })

  it('is not stopped by one page that reports a wildly different total', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) =>
      request.offset === 24 ? listingBody({ offset: 24, total: 5000, ids: productIds(24, 24) }) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(source.requests()).toHaveLength(3)
    expect(result).toMatchObject({ status: 'succeeded', stats: { listing_pages: 3, listing_pages_expected: 3, products_seen: 60 } })
  })

  it('asks for no more pages than the retailer allows', async () => {
    const pacing = JSON.stringify({ schema_version: 1, min_delay_ms: 0, max_pages_per_query: 2 })
    harness.database.sqlite.prepare('update retailers set pacing = ? where id = ?').run(pacing, harness.homeDepot.id)
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(480))
    await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(source.requests().map((url) => parseRequestSpec(url).params.nao)).toEqual(['0', '24'])
  })

  it('keeps the gap after a slow call: it is measured from when the call ended', async () => {
    const job = harness.startJob('acquire')
    // Each call takes five seconds, as one with retries would.
    const source = catalogSource(productIds(60), () => {
      harness.advance(5_000)
      return undefined
    })
    await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(harness.waits).toEqual([MIN_DELAY_MS, MIN_DELAY_MS])
  })

  it('finishes as partial when at least nine calls in ten succeeded', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(200), (request) =>
      request.productId === '100002' ? new SourceError('transient', 'timeout') : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'partial', errorCode: 'calls_failed', errorDetail: '1 of 14 calls did not succeed' })
    expect(tasks(job.pipelineRunId).find((task) => task.status === 'failed')).toMatchObject({ outcomeCode: 'transient', snapshotId: null })
  })

  it('gives up on the product calls after three in a row went unanswered, and goes on with the prices the search pages gave', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10), (request) => (request.kind === 'detail' ? new SourceError('transient', 'timeout') : undefined))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({
      status: 'partial',
      errorCode: 'calls_failed',
      errorDetail: 'Product calls were stopped after 3 went unanswered one after another; 5 of 5 are left for a later run',
      stats: { calls: 4, tasks: 6, tasks_done: 1, listing_pages: 1, product_calls: 0 },
    })
    // The two that were never tried stay pending: a job that takes over this run would still make them.
    expect([count(job.pipelineRunId, 'failed'), count(job.pipelineRunId, 'pending')]).toEqual([3, 2])
  })

  it('stops making product calls once the job has run long, and goes on with the prices', async () => {
    const job = harness.startJob('acquire')
    // The provider answers, but each product call takes six minutes.
    const source = catalogSource(productIds(10), (request) => {
      if (request.kind === 'detail') harness.advance(6 * MINUTE_MS)
      return undefined
    })
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { softJobLimitMs: 10 * MINUTE_MS } }))(harness.context(job))
    expect(result).toMatchObject({
      status: 'partial',
      errorCode: 'out_of_time',
      errorDetail: 'Product calls were stopped because the job had run for 12 minutes; 3 of 5 are left for a later run',
      stats: { calls: 3, tasks: 6, tasks_done: 3, listing_pages: 1, product_calls: 2 },
    })
    expect([count(job.pipelineRunId, 'failed'), count(job.pipelineRunId, 'pending')]).toEqual([0, 3])
  })

  it('stops a search that runs long, keeps the pages it has, and plans no product call', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(200), () => {
      harness.advance(6 * MINUTE_MS)
      return undefined
    })
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { softJobLimitMs: 10 * MINUTE_MS } }))(harness.context(job))
    expect(result).toMatchObject({
      status: 'blocked',
      errorCode: 'out_of_time',
      errorDetail: 'The search was stopped because the job had run for 12 minutes, with 2 of 9 expected pages',
      stats: { calls: 2, listing_pages: 2, listing_pages_expected: 9 },
    })
    expect(tasks(job.pipelineRunId).map((task) => `${task.kind}:${task.status}`)).toEqual(['listing:done', 'listing:done', 'listing:pending'])
  })

  it('leaves every product call for a later run when the search used up the time', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(30), () => {
      harness.advance(6 * MINUTE_MS)
      return undefined
    })
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { softJobLimitMs: 10 * MINUTE_MS } }))(harness.context(job))
    expect(result).toMatchObject({
      status: 'partial',
      errorCode: 'out_of_time',
      errorDetail: 'No product call was made because the job had run for 12 minutes; 30 are left for a later run',
      stats: { calls: 2, tasks: 2, listing_pages: 2, product_calls: 0, product_calls_deferred: 30 },
    })
  })

  it('does not report a lack of time when the search ran long but no product call was wanted', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(30), () => {
      harness.advance(6 * MINUTE_MS)
      return undefined
    })
    const first = await createAcquireStage(harness.acquireDeps(source, { limits: { softJobLimitMs: 10 * MINUTE_MS, maxDetailCallsPerRun: 0 } }))(harness.context(job))
    // The cap, not the clock, is why none was made: that is the plan, not a gap.
    expect(first).toMatchObject({ status: 'succeeded', stats: { product_calls: 0, product_calls_deferred: 30 } })
  })

  it('keeps making product calls while the timeouts are not one after another', async () => {
    const job = harness.startJob('acquire')
    const failing = new Set(['100000', '100002', '100004'])
    const source = catalogSource(productIds(10), (request) => (failing.has(request.productId ?? '') ? new SourceError('transient', 'timeout') : undefined))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'partial', errorCode: 'calls_failed', errorDetail: '3 of 6 calls did not succeed', stats: { calls: 6, product_calls: 2 } })
    expect(count(job.pipelineRunId, 'pending')).toBe(0)
  })

  it('does not take a refusal for single products as the provider not answering', async () => {
    const job = harness.startJob('acquire')
    // The provider answers, and says no to each product: say, three that were taken down.
    const gone = new Set(['100000', '100001', '100002'])
    const source = catalogSource(productIds(10), (request) => (gone.has(request.productId ?? '') ? new SourceError('provider_error', 'gone') : undefined))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(result).toMatchObject({ status: 'partial', errorDetail: '3 of 6 calls did not succeed', stats: { calls: 6, product_calls: 2 } })
  })

  it('does not count an answer it cannot read as a sign the provider is back', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10), (request) => {
      if (request.kind !== 'detail') return undefined
      return request.productId === '100001' ? JSON.stringify({ search_metadata: { status: 'Success' }, product_results: {} }) : new SourceError('transient', 'timeout')
    })
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    // Timeout, unreadable answer, timeout, timeout: three timeouts with nothing usable between them.
    expect(result).toMatchObject({ status: 'partial', errorCode: 'calls_failed', stats: { calls: 5, product_calls: 0 } })
    expect([count(job.pipelineRunId, 'failed'), count(job.pipelineRunId, 'pending')]).toEqual([4, 1])
  })

  it('keeps an unreadable search page as failed and still asks for the page after it', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) =>
      request.offset === 24 ? JSON.stringify({ search_metadata: { status: 'Success' }, search_information: 'changed' }) : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(source.requests().map((url) => parseRequestSpec(url).params.nao)).toEqual(['0', '24', '48'])
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'incomplete' })
    expect(tasks(job.pipelineRunId).find((task) => task.status === 'failed')).toMatchObject({ outcomeCode: 'schema_mismatch' })
  })

  it('stops paging at the page cap, and at an empty page', async () => {
    const capped = harness.startJob('acquire')
    const source = catalogSource(productIds(100))
    const limits = { maxPagesPerQuery: 2, maxDetailCallsPerRun: 0 }
    await createAcquireStage(harness.acquireDeps(source, { limits }))(harness.context(capped))
    expect(source.requests()).toHaveLength(2)
    harness.endRun(capped.pipelineRunId)

    const empty = harness.startJob('acquire')
    const overstated = catalogSource(productIds(24), undefined, 30)
    const result = await createAcquireStage(harness.acquireDeps(overstated, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(empty))
    expect(overstated.requests()).toHaveLength(2)
    expect(result).toMatchObject({ status: 'succeeded', stats: { listing_pages: 2, listing_pages_expected: 2 } })
  })

  it('stops for a decision when the search ends far short of the total it reported', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(24), undefined, 500)
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(result).toMatchObject({
      status: 'blocked',
      errorCode: 'incomplete',
      errorDetail: 'The search ended after 2 of 21 expected pages',
    })
  })

  it('keeps paging after a search page whose call failed, and reports the gap', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(480), (request) => (request.offset === 24 ? new SourceError('transient', 'timeout', 503) : undefined))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    const offsets = source.requests().flatMap((url) => (url.includes('product_id') ? [] : [parseRequestSpec(url).params.nao]))
    expect(offsets).toEqual(Array.from({ length: 20 }, (_, page) => String(page * 24)))
    expect(result).toMatchObject({
      status: 'partial',
      errorCode: 'calls_failed',
      stats: { listing_pages: 19, listing_pages_expected: 20, products_seen: 456 },
    })
  })

  it('stops for a decision when too many search pages failed, without spending product calls', async () => {
    const job = harness.startJob('acquire')
    const failing = new Set([24, 96, 168])
    const source = catalogSource(productIds(480), (request) =>
      request.kind === 'listing' && failing.has(request.offset) ? new SourceError('transient', 'timeout') : undefined,
    )
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 25 } }))(harness.context(job))
    // Only 17 of 20 pages: the prices are what is missing, so no product call is made either.
    expect(result).toMatchObject({
      status: 'blocked',
      errorCode: 'incomplete',
      errorDetail: '3 of 20 calls did not succeed',
      stats: { tasks: 20, tasks_done: 17, listing_pages: 17, product_calls: 0 },
    })
    expect(source.requests().some((url) => url.includes('product_id'))).toBe(false)
  })

  it('cannot continue a search whose first page failed, and says so', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(480), () => new SourceError('transient', 'timeout'))
    const result = await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    expect(source.requests()).toHaveLength(1)
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'incomplete' })
  })

  it('does not end the search at a page whose products were all unreadable', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) =>
      request.offset === 24
        ? listingBody({ offset: 24, total: 60, ids: productIds(24, 24), mangle: (items) => items.forEach((item) => delete item.title) })
        : undefined,
    )
    await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(source.requests().map((url) => parseRequestSpec(url).params.nao)).toEqual(['0', '24', '48'])
  })

  it('pages each search to its own end when a retailer has more than one', async () => {
    const aa = harness.database.sqlite.prepare("select id from categories where slug = 'batteries-aa'").get() as { id: number }
    createRetailerCategoryRepository(harness.database.db).upsert({
      retailerId: harness.homeDepot.id,
      categoryId: aa.id,
      entryUrl: 'serpapi:home_depot?q=AA%20batteries',
      label: 'A second search',
      isActive: true,
    })
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(60), (request) => {
      const isSecond = parseRequestSpec(request.url).params.q === 'AA batteries'
      return request.kind === 'listing' && isSecond ? listingBody({ offset: request.offset, total: 5, ids: productIds(5, 900) }) : undefined
    })
    const result = await createAcquireStage(harness.acquireDeps(source, { limits: { maxDetailCallsPerRun: 0 } }))(harness.context(job))
    expect(result).toMatchObject({ status: 'succeeded', stats: { listing_pages: 4, listing_pages_expected: 4, products_seen: 65 } })
  })

  it('plans the rest of the product calls when a later job takes over, and reports what was left for another run', async () => {
    const job = harness.startJob('acquire')
    const first = catalogSource(productIds(30))
    const tight = await createAcquireStage(harness.acquireDeps(first, { limits: { hourlyLimit: 4 } }))(harness.context(job))
    expect(tight).toMatchObject({ status: 'succeeded', stats: { product_calls: 2, product_calls_deferred: 28 } })

    const second = catalogSource(productIds(30))
    const result = await createAcquireStage(harness.acquireDeps(second, { limits: { hourlyLimit: 50 } }))(harness.context(job))
    expect(second.requests().map((url) => parseRequestSpec(url).params.product_id)).toEqual(['100002', '100003', '100004'])
    expect(result).toMatchObject({ status: 'succeeded', stats: { product_calls: 5, product_calls_deferred: 25 } })
  })

  it('keeps the pace across jobs: a job that takes over waits before its first call', async () => {
    const job = harness.startJob('acquire')
    let isStopping = false
    const first = catalogSource(productIds(60), () => {
      isStopping = true
      return undefined
    })
    const checkpoint = () => {
      if (isStopping) throw new StageInterrupt('shutdown')
    }
    await expect(createAcquireStage(harness.acquireDeps(first))(harness.context(job, { checkpoint }))).rejects.toBeInstanceOf(StageInterrupt)
    expect(harness.waits).toEqual([])
    await createAcquireStage(harness.acquireDeps(catalogSource(productIds(60))))(harness.context(job))
    expect(harness.waits).toEqual(Array.from({ length: 7 }, () => MIN_DELAY_MS))
  })

  it('counts a call the provider answered with an error against the budget', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10), (request) =>
      request.productId === '100000' ? new SourceError('provider_error', 'Search failed', 200) : undefined,
    )
    await createAcquireStage(harness.acquireDeps(source))(harness.context(job))
    const errored = tasks(job.pipelineRunId).find((task) => task.status === 'failed')
    expect(errored).toMatchObject({ outcomeCode: 'provider_error', httpStatus: 200, fetchedAt: harness.now() })
    expect(createFetchTaskRepository(harness.database.db).countAnsweredSince(harness.now())).toBe(6)
  })

  it.each([
    ['auth', 'auth_failed'],
    ['host_not_allowed', 'host_not_allowed'],
  ] as const)('fails the job at once on a %s error', async (code, errorCode) => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10), () => new SourceError(code, 'refused', 401))
    expect(await createAcquireStage(harness.acquireDeps(source))(harness.context(job))).toMatchObject({ status: 'failed', errorCode })
    expect(source.requests()).toHaveLength(1)
    const refused = { fetchAllowance: async () => Promise.reject(new SourceError(code, 'refused')) }
    const again = catalogSource(productIds(10))
    expect(await createAcquireStage(harness.acquireDeps(again, { provider: refused }))(harness.context(job))).toMatchObject({ errorCode })
  })

  it('fails without a key, and does nothing for a retailer whose prices are entered by hand', async () => {
    const job = harness.startJob('acquire')
    const source = catalogSource(productIds(10))
    const noKey = createAcquireStage(harness.acquireDeps(source, { connect: () => null }))
    expect(await noKey(harness.context(job))).toMatchObject({ status: 'failed', errorCode: 'missing_api_key' })
    const lowesJob = harness.jobOf(job.pipelineRunId, 'acquire', harness.lowes)
    expect(await createAcquireStage(harness.acquireDeps(source))(harness.context(lowesJob))).toEqual({ status: 'succeeded', stats: { tasks: 0 } })
    expect(source.requests()).toHaveLength(0)
  })

  it('works with the real saved responses', async () => {
    const saved = (name: string) => readFileSync(path.join('spike/fixtures/serpapi', `${name}.json`), 'utf8')
    const source = createReplaySource((request) =>
      parseRequestSpec(request.url).engine === 'home_depot' ? saved('t3-aa-store6891') : saved('t4-product-100232088-store6891'),
    )
    const job = harness.startJob('acquire')
    const limits = { maxPagesPerQuery: 1, maxDetailCallsPerRun: 1 }
    const result = await createAcquireStage(harness.acquireDeps(source, { limits }))(harness.context(job))
    expect(result).toMatchObject({ status: 'succeeded', stats: { calls: 2, products_seen: 23 } })
    expect(source.requests()[1]).toBe('serpapi:home_depot_product?delivery_zip=10451&product_id=100232088&store_id=6891')
  })

  it("keeps a category of another profile to its own tighter caps on pages and product calls, and estimates by them", async () => {
    const db = harness.database.db
    const tools = createCategoryRepository(db).upsertBySlug(
      { slug: 'power-tools', name: 'Power tools', parentSlug: null, matchingProfile: 'power_tools', priority: 4, isActive: true },
      harness.now(),
    ).category
    createRetailerCategoryRepository(db).upsert({ retailerId: harness.homeDepot.id, categoryId: tools.id, entryUrl: 'serpapi:home_depot?q=milwaukee%20m18', label: 'Search: milwaukee m18', isActive: true })
    const source = catalogSource(productIds(120))
    const job = harness.jobOf(startRun(db, 'power-tools', harness.now()).id, 'acquire')
    const limits = { estimatedPagesPerQuery: 20, monthlyBudget: 6, categoryLimits: { power_tools: { maxPagesPerQuery: 2, maxDetailCallsPerRun: 1 } } }

    const result = await createAcquireStage(harness.acquireDeps(source, { limits }))(harness.context(job))

    // Two of the five pages and one product call; the estimate is two pages, not twenty, so six calls left are enough to start.
    expect(result).toMatchObject({ status: 'succeeded', stats: { listing_pages: 2, product_calls: 1, products_seen: 48 } })
    expect(source.requests().map((url) => parseRequestSpec(url).params.q ?? '')).toEqual(['milwaukee m18', 'milwaukee m18', ''])
  })
})
