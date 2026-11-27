import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SEED_STRATEGIES } from '@/config/seed-data'
import { createMatchRepository } from '@/db/repositories/matches'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { comparisons, priceObservations, priceRecommendations, strategyConfigs } from '@/db/schema'
import { StageInterrupt } from '@/pipeline/stage'
import { createPricingBench, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

describe('recommend stage', () => {
  let harness: StageHarness
  let bench: PricingBench
  const strategies = () => createStrategyConfigRepository(harness.database.db)
  const strategyId = (name: string): number => strategies().findActive().find((strategy) => strategy.name === name)?.id ?? 0

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  /**
   * Four of our products, all packs of four:
   * - dearer: $10.00 against the same item at $9.00, cost $6.00, 10 a week
   * - cheaper: $8.00 against a pack of eight at $18.00 ($9.00 for four), cost $5.00, 30 a week
   * - unmatched: $7.00, no match, no cost
   * - underwater: $5.00, no match, cost $4.60 (the 15% floor is $5.42), 10 a week
   */
  const plantFour = () => {
    const dearer = bench.ours({ title: 'Dearer' })
    const ourDearer = bench.price(dearer, { cents: 1_000 })
    const sameItem = bench.theirs({ pack: 4 })
    const theirSame = bench.price(sameItem, { cents: 900 })
    const sameMatch = bench.pair(dearer, sameItem)
    bench.cost(dearer, 600, 10)

    const cheaper = bench.ours({ title: 'Cheaper' })
    bench.price(cheaper, { cents: 800 })
    const largerPack = bench.theirs({ pack: 8 })
    bench.price(largerPack, { cents: 1_800 })
    bench.pair(cheaper, largerPack, { type: 'equivalent' })
    bench.cost(cheaper, 500, 30)

    const unmatched = bench.ours({ title: 'Unmatched' })
    bench.price(unmatched, { cents: 700 })

    const underwater = bench.ours({ title: 'Underwater' })
    bench.price(underwater, { cents: 500 })
    bench.cost(underwater, 460, 10)
    return { dearer, ourDearer, sameItem, theirSame, sameMatch, cheaper, unmatched, underwater }
  }

  it('writes a row for each priced product and each strategy, holds included, with what shaped the number', async () => {
    const planted = plantFour()
    await bench.compare()
    const match = strategyId('Match')
    const beat = strategyId('Beat by 5%')

    const result = await bench.recommend()

    expect(result).toEqual({
      status: 'succeeded',
      stats: { priced_products: 4, simulated_products: 4, strategies: 2, comparisons: 4, recommendations: 8, price_decreases: 2, price_increases: 4, holds: 2, floor_corrections: 2 },
    })
    expect(bench.recommendations()).toHaveLength(8)
    // Match: the target is $9.00, and $8.99 is an allowed ending a cent away.
    const matched = bench.recommendationOf(planted.dearer, match)
    expect(matched).toMatchObject({
      comparisonId: bench.comparisonOf(planted.dearer)?.id,
      currentPriceCents: 1_000,
      targetPriceCents: 900,
      recommendedPriceCents: 899,
      action: 'decrease',
      reasonCode: 'match_competitor',
      unitCostCents: 600,
      marginBeforeBps: 4_000,
      marginAfterBps: 3_326,
      estWeeklyMarginDeltaCents: -1_010,
      status: 'proposed',
      createdAt: harness.now(),
    })
    expect(matched === undefined ? null : bench.constraintsOf(matched)).toEqual({ schema_version: 1, steps: [{ code: 'price_ending', before_cents: 900, after_cents: 899 }], flags: [], floor_price_cents: 706 })
    // Beat by 5%: $8.55, and no allowed ending lies near enough to take.
    const beaten = bench.recommendationOf(planted.dearer, beat)
    expect(beaten).toMatchObject({ targetPriceCents: 855, recommendedPriceCents: 855, action: 'decrease', reasonCode: 'beat_competitor', marginAfterBps: 2_982, estWeeklyMarginDeltaCents: -1_450 })
    expect(beaten === undefined ? null : bench.constraintsOf(beaten)).toEqual({ schema_version: 1, steps: [], flags: ['ending_skipped'], floor_price_cents: 706 })
    // A raise towards a dearer competitor, resting on another pack size: allowed, and marked.
    const raised = bench.recommendationOf(planted.cheaper, match)
    expect(raised).toMatchObject({ currentPriceCents: 800, targetPriceCents: 900, recommendedPriceCents: 899, action: 'increase', reasonCode: 'match_competitor', marginBeforeBps: 3_750, marginAfterBps: 4_438, estWeeklyMarginDeltaCents: 2_970 })
    expect(raised === undefined ? null : bench.constraintsOf(raised).flags).toEqual(['other_pack_match'])
    expect(bench.constraintsOf(bench.recommendationOf(planted.cheaper, beat) ?? raised!).flags).toEqual(['ending_skipped', 'other_pack_match'])
    // A hold is a row too.
    expect(bench.recommendationOf(planted.unmatched, match)).toMatchObject({
      comparisonId: bench.comparisonOf(planted.unmatched)?.id,
      currentPriceCents: 700,
      targetPriceCents: null,
      recommendedPriceCents: 700,
      action: 'hold',
      reasonCode: 'no_match',
      unitCostCents: null,
      marginBeforeBps: null,
      marginAfterBps: null,
      estWeeklyMarginDeltaCents: null,
    })
  })

  it('raises a price that is below its margin floor even with nothing to compare it with', async () => {
    const planted = plantFour()
    await bench.compare()

    await bench.recommend()

    for (const strategy of [strategyId('Match'), strategyId('Beat by 5%')]) {
      const row = bench.recommendationOf(planted.underwater, strategy)
      // Cost $4.60 at a 15% floor: $5.42 is the lowest price allowed, and no allowed ending lies between it and the +15% limit.
      expect(row).toMatchObject({ currentPriceCents: 500, targetPriceCents: 542, recommendedPriceCents: 542, action: 'increase', reasonCode: 'floor_correction', marginBeforeBps: 800, marginAfterBps: 1_513, estWeeklyMarginDeltaCents: 420 })
      expect(row === undefined ? null : bench.constraintsOf(row)).toEqual({ schema_version: 1, steps: [], flags: ['below_floor_now', 'ending_skipped'], floor_price_cents: 542 })
    }
  })

  it('leaves no price with a cost row below its margin floor', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()

    const costOf = new Map(bench.costs().map((cost) => [cost.productId, cost.unitCostCents]))
    const priced = bench.recommendations().filter((row) => costOf.has(row.productId))
    expect(priced).toHaveLength(6)
    for (const row of priced) {
      const cost = costOf.get(row.productId) ?? 0
      // Margin on price of at least 15%, without rounding: price x 85 >= cost x 100.
      expect((row.recommendedPriceCents ?? 0) * 85).toBeGreaterThanOrEqual(cost * 100)
    }
  })

  it('can be traced from the recommendation to the two readings, the match, the cost and the strategy', async () => {
    const planted = plantFour()
    await bench.compare()
    await bench.recommend()
    const { db } = harness.database
    const row = bench.recommendationOf(planted.dearer, strategyId('Match'))

    const comparison = db.select().from(comparisons).where(eq(comparisons.id, row?.comparisonId ?? 0)).get()
    expect(comparison).toMatchObject({ pipelineRunId: row?.pipelineRunId, sourceProductId: planted.dearer.id, matchId: planted.sameMatch, selfObservationId: planted.ourDearer.id, competitorObservationId: planted.theirSame.id })
    const ours = db.select().from(priceObservations).where(eq(priceObservations.id, comparison?.selfObservationId ?? 0)).get()
    const theirs = db.select().from(priceObservations).where(eq(priceObservations.id, comparison?.competitorObservationId ?? 0)).get()
    expect([ours?.productId, ours?.priceCents]).toEqual([planted.dearer.id, row?.currentPriceCents])
    expect([theirs?.productId, theirs?.priceCents]).toEqual([planted.sameItem.id, comparison?.competitorPriceCents])
    // Each reading names the archived response it was parsed from.
    expect(ours?.snapshotId).toBeGreaterThan(0)
    expect(theirs?.snapshotId).toBeGreaterThan(0)
    const pair = createMatchRepository(db).findBetween(harness.lowes.id, harness.homeDepot.id).find((match) => match.id === comparison?.matchId)
    expect(pair).toMatchObject({ sourceProductId: planted.dearer.id, targetProductId: planted.sameItem.id })
    expect(bench.costs().find((cost) => cost.productId === row?.productId)?.unitCostCents).toBe(row?.unitCostCents)
    const [strategy] = strategies().findByIds([row?.strategyConfigId ?? 0])
    expect(strategy).toMatchObject({ name: 'Match', strategyType: 'match', params: { floor_margin_bps: 1_500, max_change_bps: 1_500 } })
  })

  it('adds the figures of each strategy to the run, and keeps the comparison figures', async () => {
    plantFour()
    await bench.compare()
    const compared = bench.kpis()

    await bench.recommend()

    expect(bench.kpis()).toEqual({
      ...compared,
      strategies: [
        // -$10.10 a week on the cut, +$29.70 and +$4.20 on the two raises.
        { strategy_config_id: strategyId('Match'), products: 4, decrease: 1, increase: 2, hold: 1, floor_corrections: 1, other_pack_moves: 1, reasons: { match_competitor: 2, no_match: 1, floor_correction: 1 }, opportunity_cents: 2_380, increase_cents: 3_390, decrease_cents: -1_010 },
        { strategy_config_id: strategyId('Beat by 5%'), products: 4, decrease: 1, increase: 2, hold: 1, floor_corrections: 1, other_pack_moves: 1, reasons: { beat_competitor: 2, no_match: 1, floor_correction: 1 }, opportunity_cents: 620, increase_cents: 2_070, decrease_cents: -1_450 },
      ],
    })
  })

  it('uses the strategies the run was started with while it runs, and the ones active now once it has ended', async () => {
    const planted = plantFour()
    const job = bench.jobOf('recommend')
    await bench.compare()
    const [matchSeed] = SEED_STRATEGIES
    const before = strategyId('Match')
    // The Match strategy is edited while the run is in progress: same items only from now on.
    const edited = strategies().ensureVersion({ ...matchSeed, params: { ...matchSeed.params, eligible_match_types: ['exact'] } }, harness.now()).config
    expect(edited.id).not.toBe(before)

    await bench.recommend(job)
    expect([...new Set(bench.recommendations().map((row) => row.strategyConfigId))]).toEqual([before, strategyId('Beat by 5%')])
    expect(bench.recommendationOf(planted.cheaper, before)).toMatchObject({ action: 'increase' })

    harness.endRun(job.pipelineRunId)
    await bench.recommend(job)
    expect([...new Set(bench.recommendations().map((row) => row.strategyConfigId))].sort()).toEqual([strategyId('Beat by 5%'), edited.id].sort())
    expect(bench.recommendationOf(planted.cheaper, edited.id)).toMatchObject({ action: 'hold', reasonCode: 'match_type_not_allowed', recommendedPriceCents: 800 })
    expect(bench.kpis()?.strategies.map((figures) => figures.strategy_config_id).sort()).toEqual([strategyId('Beat by 5%'), edited.id].sort())
  })

  it('writes no recommendation when no strategy applies, and says so in the figures', async () => {
    plantFour()
    const job = bench.jobOf('recommend')
    await bench.compare()
    harness.endRun(job.pipelineRunId)
    harness.database.db.update(strategyConfigs).set({ isActive: false }).run()

    const result = await bench.recommend(job)

    expect(result).toMatchObject({ status: 'succeeded', stats: { priced_products: 4, strategies: 0, recommendations: 0 } })
    expect(bench.recommendations()).toEqual([])
    expect(bench.kpis()?.strategies).toEqual([])
  })

  it('replaces the rows of the run when it runs again', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    const first = bench.recommendations()
    harness.advance()

    const result = await bench.recommend()

    expect(result).toMatchObject({ status: 'succeeded', stats: { recommendations: 8 } })
    const again = bench.recommendations()
    expect(again).toHaveLength(8)
    expect(again.map((row) => ({ ...row, id: 0, createdAt: 0 }))).toEqual(first.map((row) => ({ ...row, id: 0, createdAt: 0 })))
    expect(again.every((row) => row.createdAt === harness.now())).toBe(true)
  })

  it('refuses to run again once a person has decided a recommendation of the run, and changes nothing', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    const [first] = bench.recommendations()
    harness.database.db.update(priceRecommendations).set({ status: 'dismissed' }).where(eq(priceRecommendations.id, first.id)).run()
    const decided = bench.recommendations()
    const figures = bench.kpis()
    harness.advance()

    const result = await bench.recommend()

    expect(result).toMatchObject({ status: 'failed', errorCode: 'recommendations_decided' })
    expect(bench.recommendations()).toEqual(decided)
    expect(bench.kpis()).toEqual(figures)
  })

  it('does nothing when the compare step queued before it ended without finishing', async () => {
    plantFour()
    await bench.compare()
    await bench.recommend()
    const before = { recommendations: bench.recommendations(), kpis: bench.kpis() }

    // The run is compared again; the comparison is refused, so the rows on file are the old ones.
    const compare = bench.queueAgain('compare')
    const again = bench.queueAgain('recommend')
    bench.endJob(compare, 'failed', 'earlier_step_unfinished')
    const refused = await bench.recommend(again)

    expect(refused).toMatchObject({ status: 'failed', errorCode: 'earlier_step_unfinished', errorDetail: expect.stringContaining('compare step') })
    expect(bench.recommendations()).toEqual(before.recommendations)
    expect(bench.kpis()).toEqual(before.kpis)

    bench.endJob(compare, 'succeeded')
    expect(await bench.recommend(again)).toMatchObject({ status: 'succeeded' })
  })

  it('holds every product of a run that compared nothing, and still writes the figures', async () => {
    const planted = plantFour()
    // The compare step ended without writing a row or a figure.
    bench.endJob(bench.jobOf('compare'), 'succeeded')

    const result = await bench.recommend()

    expect(result).toMatchObject({ status: 'succeeded', stats: { priced_products: 4, comparisons: 0, recommendations: 8, holds: 8 } })
    expect(bench.recommendationOf(planted.dearer, strategyId('Match'))).toMatchObject({ comparisonId: null, currentPriceCents: null, recommendedPriceCents: null, action: 'hold', reasonCode: 'no_current_price' })
    // No compare step counted the made-up products, so this step does: the pages mark the figures by that count.
    expect(bench.kpis()).toMatchObject({ as_of: harness.now(), simulated_products: 4, competitors: [], strategies: [{ products: 4, hold: 4 }, { products: 4, hold: 4 }] })
  })

  it('does not act on a comparison whose details cannot be read', async () => {
    const planted = plantFour()
    await bench.compare()
    harness.database.db.update(comparisons).set({ details: 'not json' }).where(eq(comparisons.sourceProductId, planted.dearer.id)).run()

    await bench.recommend()

    expect(bench.recommendationOf(planted.dearer, strategyId('Match'))).toMatchObject({ action: 'hold', reasonCode: 'not_comparable', recommendedPriceCents: 1_000 })
  })

  it('holds when the competitor is out of stock, and when the price stands apart from two other pack sizes', async () => {
    const outOfStock = bench.ours()
    bench.price(outOfStock, { cents: 1_000 })
    const gone = bench.theirs()
    bench.price(gone, { cents: 900, availability: 'out_of_stock' })
    bench.pair(outOfStock, gone)
    bench.cost(outOfStock, 600)
    const apart = bench.ours()
    bench.price(apart, { cents: 1_000 })
    const four = bench.theirs({ pack: 4 })
    bench.price(four, { cents: 2_000 })
    bench.pair(apart, four)
    for (const [pack, cents] of [[2, 460], [8, 1_800]] as const) {
      const sibling = bench.theirs({ pack })
      bench.price(sibling, { cents })
      bench.pair(apart, sibling, { type: 'equivalent' })
    }
    bench.cost(apart, 600)
    await bench.compare()

    await bench.recommend()

    expect(bench.recommendationOf(outOfStock, strategyId('Match'))).toMatchObject({ action: 'hold', reasonCode: 'competitor_out_of_stock' })
    expect(bench.recommendationOf(apart, strategyId('Match'))).toMatchObject({ action: 'hold', reasonCode: 'competitor_price_outlier' })
  })

  it('writes nothing once the job is no longer its own, and fails a job that names no run', async () => {
    plantFour()
    await bench.compare()
    const taken = new AbortController()
    taken.abort()

    await expect(bench.recommend(undefined, { signal: taken.signal })).rejects.toBeInstanceOf(StageInterrupt)
    expect(bench.recommendations()).toEqual([])

    expect(await bench.recommend({ ...bench.jobOf('recommend'), pipelineRunId: 9_999 })).toMatchObject({ status: 'failed', errorCode: 'bad_job' })
  })
})
