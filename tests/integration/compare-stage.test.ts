import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { DbError } from '@/db/errors'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { queueRecompare, startRun } from '@/db/run-control'
import { priceRecommendations } from '@/db/schema'
import { StageInterrupt } from '@/pipeline/stage'
import { createPricingBench, DAY_MS, type PricingBench } from './pricing-helpers'
import { createStageHarness, LOWES_STORE, type StageHarness } from './stage-helpers'

const HOUR_MS = 60 * 60 * 1000
const EMPTY_POPULATION = { products: 0, cheaper: 0, parity: 0, pricier: 0, win_rate_bps: null, parity_rate_bps: null, price_index_bps: null, weighted_price_index_bps: null, weighted_products: 0 }

describe('compare stage', () => {
  let harness: StageHarness
  let bench: PricingBench

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  /** Four of our products: one dearer than the same item, one cheaper than a larger pack, one unmatched, one whose competitor price is old. */
  const plantFour = () => {
    const dearer = bench.ours({ title: 'Dearer' })
    const ourDearer = bench.price(dearer, { cents: 1_000 })
    const sameItem = bench.theirs({ pack: 4 })
    const theirSame = bench.price(sameItem, { cents: 900 })
    const sameMatch = bench.pair(dearer, sameItem, { confidence: 0.97 })
    bench.cost(dearer, 600, 10)

    const cheaper = bench.ours({ title: 'Cheaper' })
    bench.price(cheaper, { cents: 800 })
    const largerPack = bench.theirs({ pack: 8 })
    bench.price(largerPack, { cents: 1_800 })
    bench.pair(cheaper, largerPack, { type: 'equivalent' })
    bench.cost(cheaper, 500, 30)

    const unmatched = bench.ours({ title: 'Unmatched' })
    const ourUnmatched = bench.price(unmatched, { cents: 700 })

    const stale = bench.ours({ title: 'Stale' })
    bench.price(stale, { cents: 1_200 })
    const old = bench.theirs()
    const theirOld = bench.price(old, { cents: 1_100, at: harness.now() - 11 * DAY_MS })
    const staleMatch = bench.pair(stale, old)
    return { dearer, ourDearer, theirSame, sameMatch, cheaper, unmatched, ourUnmatched, stale, theirOld, staleMatch }
  }

  it('writes a row for each priced product and competitor, comparable or not, naming what it used', async () => {
    const planted = plantFour()

    const result = await bench.compare()

    expect(result).toEqual({
      status: 'succeeded',
      // All four are made-up products: the run page marks the counts by that number.
      stats: { priced_products: 4, simulated_products: 4, competitors: 1, compared: 2, compared_same_item: 1, shown_only: 0, no_match: 1, not_comparable: 1, cheaper: 1, parity: 0, pricier: 1, competitor_promotions: 0, stock_unknown: 0, price_outliers: 0 },
    })
    expect(bench.comparisons()).toHaveLength(4)
    expect(bench.comparisonOf(planted.dearer)).toMatchObject({
      pipelineRunId: bench.runId(),
      competitorRetailerId: harness.homeDepot.id,
      matchId: planted.sameMatch,
      matchType: 'exact',
      matchConfidence: 0.97,
      matchStatus: 'auto_accepted',
      packRatioBps: 10_000,
      selfObservationId: planted.ourDearer.id,
      competitorObservationId: planted.theirSame.id,
      selfPriceCents: 1_000,
      competitorPriceCents: 900,
      competitorEquivPriceCents: 900,
      gapCents: 100,
      gapBps: 1_111,
      position: 'pricier',
      exclusionReason: null,
    })
    // A pack of eight at $18.00 is $9.00 for our four.
    expect(bench.comparisonOf(planted.cheaper)).toMatchObject({ matchType: 'equivalent', packRatioBps: 20_000, competitorPriceCents: 1_800, competitorEquivPriceCents: 900, gapCents: -100, gapBps: -1_111, position: 'cheaper', exclusionReason: null })
    expect(bench.comparisonOf(planted.unmatched)).toMatchObject({ matchId: null, selfObservationId: planted.ourUnmatched.id, selfPriceCents: 700, competitorObservationId: null, gapCents: null, position: 'not_comparable', exclusionReason: 'no_match' })
    // The row that cannot be compared still names the match and the old reading it would have used.
    expect(bench.comparisonOf(planted.stale)).toMatchObject({ matchId: planted.staleMatch, competitorObservationId: planted.theirOld.id, selfPriceCents: 1_200, competitorEquivPriceCents: null, position: 'not_comparable', exclusionReason: 'competitor_price_stale' })
  })

  it('writes the figures of the run, with the same-item figures beside them', async () => {
    plantFour()

    await bench.compare()

    expect(bench.kpis()).toEqual({
      schema_version: 1,
      computed_at: harness.now(),
      as_of: harness.now(),
      simulated_products: 4,
      competitors: [
        {
          retailer_id: harness.homeDepot.id,
          in_scope_products: 4,
          // (10.00 + 8.00) ÷ (9.00 + 9.00) = 1.0000; weighted by 10 and 30 units: 340.00 ÷ 360.00 = 0.9444.
          population: { products: 2, cheaper: 1, parity: 0, pricier: 1, win_rate_bps: 5_000, parity_rate_bps: 0, price_index_bps: 10_000, weighted_price_index_bps: 9_444, weighted_products: 2 },
          same_item: { products: 1, cheaper: 0, parity: 0, pricier: 1, win_rate_bps: 0, parity_rate_bps: 0, price_index_bps: 11_111, weighted_price_index_bps: 11_111, weighted_products: 1 },
          coverage_bps: 5_000,
          with_comparable: 2,
          coverage_with_comparable_bps: 5_000,
          match_types: { exact: 2, equivalent: 1, comparable: 0, none: 1 },
          match_statuses: { auto_accepted: 3, approved: 0 },
          excluded: { no_match: 1, competitor_price_stale: 1 },
          flags: {},
        },
      ],
      strategies: [],
    })
  })

  it('records a promotion, the stock, and a price that stands apart from the other pack sizes', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000, regularCents: 1_200, isPromo: true })
    const sameItem = bench.theirs({ pack: 4 })
    bench.price(sameItem, { cents: 2_000, regularCents: 2_400, isPromo: true, availability: 'unknown' })
    bench.pair(ours, sameItem)
    // Two other pack sizes of the same product agree on about $2.30 a battery; the pack of four asks $6.00 at its regular price.
    const two = bench.theirs({ pack: 2 })
    bench.price(two, { cents: 460 })
    bench.pair(ours, two, { type: 'equivalent' })
    const eight = bench.theirs({ pack: 8 })
    bench.price(eight, { cents: 1_800 })
    bench.pair(ours, eight, { type: 'equivalent' })

    const result = await bench.compare()

    const row = bench.comparisonOf(ours)
    expect(row).toMatchObject({ matchType: 'exact', competitorPriceCents: 2_000, position: 'cheaper', exclusionReason: null })
    expect(row === undefined ? null : bench.detailsOf(row)).toEqual({
      schema_version: 1,
      flags: ['competitor_promo', 'self_promo', 'competitor_stock_unknown', 'price_outlier'],
      competitor_availability: 'unknown',
      competitor_regular_price_cents: 2_400,
      outlier: { direction: 'above', siblings: 2, holds: true, nearest_price_cents: 460, nearest_pack_count: 2 },
      accepted_matches: 3,
    })
    expect(result.stats).toMatchObject({ competitor_promotions: 1, stock_unknown: 1, price_outliers: 1 })
    expect(bench.kpis()?.competitors[0].flags).toEqual({ competitor_promo: 1, self_promo: 1, competitor_stock_unknown: 1, price_outlier: 1 })
  })

  it('shows a similar product and an out-of-bounds pack without counting them', async () => {
    const similar = bench.ours()
    bench.price(similar, { cents: 1_000 })
    const other = bench.theirs()
    bench.price(other, { cents: 900 })
    bench.pair(similar, other, { type: 'comparable', confidence: 0.6 })
    const bulk = bench.ours({ pack: 4 })
    bench.price(bulk, { cents: 1_000 })
    const big = bench.theirs({ pack: 24 })
    bench.price(big, { cents: 3_000 })
    bench.pair(bulk, big, { type: 'equivalent' })

    const result = await bench.compare()

    expect(bench.comparisonOf(similar)).toMatchObject({ position: 'pricier', gapCents: 100, exclusionReason: 'comparable_only' })
    expect(bench.comparisonOf(bulk)).toMatchObject({ packRatioBps: 60_000, competitorEquivPriceCents: 500, position: 'pricier', exclusionReason: 'pack_ratio_out_of_bounds' })
    expect(result.stats).toMatchObject({ compared: 0, shown_only: 2, not_comparable: 0 })
    expect(bench.kpis()?.competitors[0]).toMatchObject({ population: EMPTY_POPULATION, coverage_bps: 0, with_comparable: 1, coverage_with_comparable_bps: 5_000 })
  })

  it('takes each retailer’s store from its own row: a price read at another store is not compared', async () => {
    const elsewhere = bench.ours({ isSimulated: false })
    bench.price(elsewhere, { cents: 1_000 })
    const wrongStore = bench.theirs()
    bench.price(wrongStore, { cents: 900, storeId: '0121' })
    bench.pair(elsewhere, wrongStore)
    const unnamed = bench.ours()
    bench.price(unnamed, { cents: 1_000 })
    const noStore = bench.theirs()
    bench.price(noStore, { cents: 900, storeId: null })
    bench.pair(unnamed, noStore)

    await bench.compare()
    expect(bench.comparisonOf(elsewhere)).toMatchObject({ exclusionReason: 'competitor_other_store', position: 'not_comparable' })
    expect(bench.comparisonOf(unnamed)).toMatchObject({ exclusionReason: 'competitor_other_store' })

    // Our own store is not pinned until the environment names it; once it is, our readings must name it too.
    harness.setStore(harness.lowes, LOWES_STORE)
    await bench.compare()
    expect(bench.comparisonOf(elsewhere)).toMatchObject({ exclusionReason: 'self_other_store', selfPriceCents: null })
  })

  it('does not hold a made-up product to the store our real prices are pinned to', async () => {
    // The store number is set while the made-up sheet, which carries its own store, is still in use.
    harness.setStore(harness.lowes, LOWES_STORE)
    const madeUp = bench.ours()
    bench.price(madeUp, { cents: 1_000, storeId: 'SIM-0000' })
    const real = bench.ours({ isSimulated: false })
    bench.price(real, { cents: 1_000, storeId: 'SIM-0000' })
    const theirs = bench.theirs()
    bench.price(theirs, { cents: 900 })
    bench.pair(madeUp, theirs)
    bench.pair(real, theirs)

    const result = await bench.compare()

    expect(bench.comparisonOf(madeUp)).toMatchObject({ exclusionReason: null, selfPriceCents: 1_000, position: 'pricier' })
    expect(bench.comparisonOf(real)).toMatchObject({ exclusionReason: 'self_other_store', selfPriceCents: null })
    expect(result).toMatchObject({ stats: { compared: 1, not_comparable: 1, simulated_products: 1 } })
  })

  it('does not compare two prices read more than three days apart, or a price older than ten days', async () => {
    const apart = bench.ours()
    bench.price(apart, { cents: 1_000, at: harness.now() - 5 * DAY_MS })
    const recent = bench.theirs()
    bench.price(recent, { cents: 900, at: harness.now() - HOUR_MS })
    bench.pair(apart, recent)
    const old = bench.ours()
    bench.price(old, { cents: 1_000, at: harness.now() - 10 * DAY_MS - HOUR_MS })
    const fresh = bench.theirs()
    bench.price(fresh, { cents: 900 })
    bench.pair(old, fresh)

    await bench.compare()

    expect(bench.comparisonOf(apart)).toMatchObject({ exclusionReason: 'prices_too_far_apart', selfPriceCents: 1_000, competitorPriceCents: 900, gapCents: null })
    expect(bench.comparisonOf(old)).toMatchObject({ exclusionReason: 'self_price_stale', selfPriceCents: null })
  })

  it('replaces the rows of the run when it runs again, and removes the recommendations made from the old ones', async () => {
    const planted = plantFour()
    await bench.compare()
    await bench.recommend()
    expect(bench.recommendations().length).toBeGreaterThan(0)
    expect(bench.kpis()?.strategies.length).toBeGreaterThan(0)
    // A review in between: the pair is no longer accepted.
    harness.database.sqlite.prepare('update matches set status = ? where id = ?').run('rejected', planted.sameMatch)

    const result = await bench.compare()

    expect(result).toMatchObject({ status: 'succeeded', stats: { priced_products: 4, compared: 1, no_match: 2 } })
    expect(bench.comparisons()).toHaveLength(4)
    expect(bench.comparisonOf(planted.dearer)).toMatchObject({ matchId: null, exclusionReason: 'no_match' })
    expect(bench.recommendations()).toEqual([])
    expect(bench.kpis()?.strategies).toEqual([])
  })

  it('refuses to run again once a person has decided a recommendation of the run, and changes nothing', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    const before = { comparisons: bench.comparisons(), kpis: bench.kpis() }
    const [first] = bench.recommendations()
    harness.database.db.update(priceRecommendations).set({ status: 'accepted' }).where(eq(priceRecommendations.id, first.id)).run()
    const decided = bench.recommendations()

    const result = await bench.compare()

    expect(result).toMatchObject({ status: 'failed', errorCode: 'recommendations_decided' })
    expect(bench.comparisons()).toEqual(before.comparisons)
    expect(bench.recommendations()).toEqual(decided)
    expect(bench.kpis()).toEqual(before.kpis)
  })

  it('does nothing when the cost step queued before it ended without finishing, so a run compared again is never half redone', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    const before = { comparisons: bench.comparisons(), recommendations: bench.recommendations(), kpis: bench.kpis() }

    // The run is compared again and its cost step fails: a line of the cost file is broken.
    const costs = bench.queueAgain('simulate_costs')
    const again = bench.queueAgain('compare')
    bench.endJob(costs, 'failed', 'cost_file_invalid')
    const refused = await bench.compare({}, again)

    expect(refused).toMatchObject({ status: 'failed', errorCode: 'earlier_step_unfinished', errorDetail: expect.stringContaining('cost_file_invalid') })
    expect(bench.comparisons()).toEqual(before.comparisons)
    expect(bench.recommendations()).toEqual(before.recommendations)
    expect(bench.kpis()).toEqual(before.kpis)

    // A cost step that was cancelled, or stopped for a decision, is no better. Nor is one that has not been worked to its end:
    // only a finished cost step is built on, whatever order the jobs were picked up in.
    for (const status of ['cancelled', 'blocked', 'queued', 'running'] as const) {
      bench.endJob(costs, status)
      expect(await bench.compare({}, again), status).toMatchObject({ status: 'failed', errorCode: 'earlier_step_unfinished', errorDetail: expect.stringContaining(status) })
    }
    // One that finished, with gaps or without, lets the comparison run.
    bench.endJob(costs, 'partial')
    expect(await bench.compare({}, again)).toMatchObject({ status: 'succeeded' })
  })

  it('is not queued again for a run with a recommendation a person decided', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    harness.endRun(bench.runId())
    const [first] = bench.recommendations()
    harness.database.db.update(priceRecommendations).set({ status: 'dismissed' }).where(eq(priceRecommendations.id, first.id)).run()
    const jobsBefore = harness.database.sqlite.prepare('select count(*) as n from jobs').get()

    const refusal = (() => {
      try {
        queueRecompare(harness.database.db, bench.runId(), harness.now())
        return null
      } catch (error) {
        return error
      }
    })()

    expect(refusal).toBeInstanceOf(DbError)
    expect((refusal as DbError).code).toBe('recommendations_decided')
    expect(harness.database.sqlite.prepare('select count(*) as n from jobs').get()).toEqual(jobsBefore)
  })

  it('judges an ended run by the moment it ended, and ignores what later runs collected', async () => {
    const ours = bench.ours()
    bench.price(ours, { cents: 1_000 })
    const theirs = bench.theirs()
    bench.price(theirs, { cents: 900 })
    bench.pair(ours, theirs)
    const job = bench.jobOf('compare')
    harness.endRun(job.pipelineRunId)
    const endedAt = createPipelineRunRepository(harness.database.db).findById(job.pipelineRunId)?.finishedAt
    harness.advance(30 * DAY_MS)
    const later = startRun(harness.database.db, 'batteries', harness.now()).id
    bench.price(ours, { cents: 1_500, runId: later })
    bench.price(theirs, { cents: 700, runId: later })

    const result = await bench.compare({}, job)

    // Thirty days on, the run's own prices are still the ones compared, and still fresh as of its end.
    expect(result).toMatchObject({ status: 'succeeded', stats: { compared: 1 } })
    expect(bench.comparisonOf(ours)).toMatchObject({ selfPriceCents: 1_000, competitorPriceCents: 900, exclusionReason: null })
    expect(bench.kpis()).toMatchObject({ as_of: endedAt, computed_at: harness.now() })
    expect(endedAt).toBeLessThan(harness.now())
  })

  it('compares an ended run again with the readings it had, though a later run has replaced one of them since', async () => {
    const observations = createPriceObservationRepository(harness.database.db)
    const ours = bench.ours()
    // Typed in wrongly and put right by a second sheet while the run was still going: the run never compared the first.
    const mistyped = bench.price(ours, { cents: 9_999 })
    observations.supersede(mistyped.id, harness.now())
    const entered = bench.price(ours, { cents: 1_000 })
    const theirs = bench.theirs()
    bench.price(theirs, { cents: 900 })
    bench.pair(ours, theirs)
    const job = bench.jobOf('compare')
    harness.endRun(job.pipelineRunId)
    harness.advance(DAY_MS)
    // A later run's sheet gives another price for the same day: the entry is replaced, and the new one is the later run's.
    const later = startRun(harness.database.db, 'batteries', harness.now()).id
    observations.supersede(entered.id, harness.now())
    bench.price(ours, { cents: 1_200, at: entered.observedAt, runId: later })

    const result = await bench.compare({}, job)

    // Without the replaced entry the run would be left with no price of ours at all.
    expect(result).toMatchObject({ status: 'succeeded', stats: { compared: 1 } })
    expect(bench.comparisonOf(ours)).toMatchObject({ selfObservationId: entered.id, selfPriceCents: 1_000, competitorPriceCents: 900, exclusionReason: null })
  })

  it('succeeds with nothing to compare: no product of ours, or no retailer of ours in the run', async () => {
    bench.price(bench.theirs(), { cents: 900 })

    expect(await bench.compare()).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, competitors: 1, compared: 0 } })
    expect(bench.comparisons()).toEqual([])
    expect(bench.kpis()).toMatchObject({ simulated_products: 0, competitors: [{ in_scope_products: 0, population: EMPTY_POPULATION, coverage_bps: null }], strategies: [] })

    const job = bench.jobOf('compare')
    const config = JSON.parse(harness.database.sqlite.prepare('select config_snapshot as config from pipeline_runs where id = ?').pluck().get(job.pipelineRunId) as string)
    const withoutUs = { ...config, plan: config.plan.filter((step: { retailerId: number | null }) => step.retailerId !== harness.lowes.id) }
    harness.database.sqlite.prepare('update pipeline_runs set config_snapshot = ? where id = ?').run(JSON.stringify(withoutUs), job.pipelineRunId)
    bench.price(bench.ours(), { cents: 1_000 })

    expect(await bench.compare({}, job)).toMatchObject({ status: 'succeeded', stats: { priced_products: 0, competitors: 0 } })
    expect(bench.kpis()).toMatchObject({ competitors: [], strategies: [] })
  })

  it('counts a product without a cost row in the plain index and leaves it out of the weighted one', async () => {
    const planted = plantFour()
    harness.database.sqlite.prepare('delete from product_costs where product_id = ?').run(planted.cheaper.id)

    await bench.compare()

    expect(bench.kpis()?.competitors[0].population).toMatchObject({ products: 2, price_index_bps: 10_000, weighted_price_index_bps: 11_111, weighted_products: 1 })
  })

  it('writes nothing once the job is no longer its own, and fails a job that names no run', async () => {
    plantFour()
    const taken = new AbortController()
    taken.abort()

    await expect(bench.compare({}, undefined, { signal: taken.signal })).rejects.toBeInstanceOf(StageInterrupt)
    expect(bench.comparisons()).toEqual([])
    expect(bench.kpis()).toBeNull()

    expect(await bench.compare({}, { ...bench.jobOf('compare'), pipelineRunId: 9_999 })).toMatchObject({ status: 'failed', errorCode: 'bad_job' })
  })
})
