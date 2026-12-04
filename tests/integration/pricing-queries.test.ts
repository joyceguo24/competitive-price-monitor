import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadComparison, loadComparisonList, loadComparisonsByIds, type ComparisonFilters } from '@/db/queries/comparison-list'
import { loadPricingRun } from '@/db/queries/pricing-run'
import { loadRecommendationDetail, loadRecommendationExport, loadRecommendationList, type RecommendationFilters } from '@/db/queries/recommendation-list'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createStrategyConfigRepository } from '@/db/repositories/strategy-configs'
import { startRun } from '@/db/run-control'
import { comparisons, pipelineRuns, priceRecommendations, strategyConfigs } from '@/db/schema'
import { createPricingBench, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const PAGE_SIZE = 50

describe('pricing page queries', () => {
  let harness: StageHarness
  let bench: PricingBench
  const strategyId = (name: string): number =>
    createStrategyConfigRepository(harness.database.db)
      .findActive()
      .find((strategy) => strategy.name === name)?.id ?? 0

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  /**
   * Five of our products: dearer than the same item, cheaper than a pack of
   * eight, compared with a similar product only, unmatched, and one below its
   * margin floor with nothing to compare it with. The seeded strategies act
   * on the same item only, so the pack of eight is compared and moves no price.
   */
  const plant = async () => {
    const dearer = bench.ours({ title: 'B dearer' })
    const ourDearer = bench.price(dearer, { cents: 1_000 })
    const sameItem = bench.theirs({ title: 'Their same item', pack: 4 })
    const theirSame = bench.price(sameItem, { cents: 900, regularCents: 1_100, isPromo: true, pageKind: 'detail' })
    const sameMatch = bench.pair(dearer, sameItem, { confidence: 0.97 })
    bench.cost(dearer, 600, 10)

    const cheaper = bench.ours({ title: 'A cheaper' })
    bench.price(cheaper, { cents: 800 })
    const largerPack = bench.theirs({ pack: 8 })
    bench.price(largerPack, { cents: 1_800 })
    bench.pair(cheaper, largerPack, { type: 'equivalent' })
    bench.cost(cheaper, 500, 30)

    const similar = bench.ours({ title: 'C similar' })
    bench.price(similar, { cents: 1_000 })
    const other = bench.theirs()
    bench.price(other, { cents: 500 })
    bench.pair(similar, other, { type: 'comparable', confidence: 0.6 })

    const unmatched = bench.ours({ title: 'D unmatched', isSimulated: false })
    bench.price(unmatched, { cents: 700 })

    const underwater = bench.ours({ title: 'E underwater' })
    bench.price(underwater, { cents: 500 })
    bench.cost(underwater, 460, 10)

    await bench.compare()
    await bench.recommend()
    return { dearer, ourDearer, sameItem, theirSame, sameMatch, cheaper, similar, unmatched, underwater }
  }

  describe('loadPricingRun', () => {
    it('gives nothing before any run has been compared', () => {
      bench.runId()
      expect(loadPricingRun(harness.database.db)).toBeNull()
      expect(loadPricingRun(harness.database.db, bench.runId())).toBeNull()
    })

    it('gives the newest compared run with its figures and the names they refer to', async () => {
      await plant()

      const run = loadPricingRun(harness.database.db)

      expect(run).toMatchObject({ id: bench.runId(), categoryName: 'Batteries', status: 'running', finishedAt: null, asOf: harness.now(), computedAt: harness.now(), simulatedProducts: 4 })
      expect(run?.competitors).toMatchObject([{ retailer_id: harness.homeDepot.id, retailerName: 'The Home Depot', in_scope_products: 5, population: { products: 2 } }])
      expect(run?.strategies.map((figures) => [figures.name, figures.strategyType, figures.isActive, figures.products])).toEqual([
        ['Match', 'match', true, 5],
        ['Beat by 5%', 'beat_pct', true, 5],
      ])
      // What each strategy version acts on comes with its figures: the page words its notes from it.
      expect(run?.strategies.map((figures) => figures.actsOn)).toEqual([['exact'], ['exact']])
    })

    it('gives the run asked for, not a newer one, and nothing for a run that was never compared', async () => {
      await plant()
      const compared = bench.runId()
      harness.endRun(compared)
      const later = startRun(harness.database.db, 'batteries', harness.now() + 1).id

      expect(loadPricingRun(harness.database.db)?.id).toBe(compared)
      expect(loadPricingRun(harness.database.db, compared)?.id).toBe(compared)
      expect(loadPricingRun(harness.database.db, later)).toBeNull()
    })

    it('gives the newest compared run of a root category, and a run asked for by number whatever its category', async () => {
      await plant()
      const { db } = harness.database
      const compared = bench.runId()
      const bags = createCategoryRepository(db).upsertBySlug({ slug: 'trash-bags', name: 'Trash bags', parentSlug: null, matchingProfile: 'trash_bags', priority: 2, isActive: true }, harness.now()).category
      const bagsRun = startRun(db, 'trash-bags', harness.now() + 1).id
      expect(loadPricingRun(db, undefined, bags.id)).toBeNull()
      // Compared: the other category's run gets figures of the same shape.
      const kpis = db.select({ kpis: pipelineRuns.kpis }).from(pipelineRuns).where(eq(pipelineRuns.id, compared)).get()?.kpis ?? null
      db.update(pipelineRuns).set({ kpis }).where(eq(pipelineRuns.id, bagsRun)).run()

      expect(loadPricingRun(db, undefined, bench.categoryId)).toMatchObject({ id: compared, categoryId: bench.categoryId, categoryName: 'Batteries', profile: 'batteries' })
      expect(loadPricingRun(db, undefined, bags.id)).toMatchObject({ id: bagsRun, categoryId: bags.id, categoryName: 'Trash bags', profile: 'trash_bags' })
      // With no category named, the newest of any; a run asked for by number is given whatever its category.
      expect(loadPricingRun(db)?.id).toBe(bagsRun)
      expect(loadPricingRun(db, compared, bags.id)?.id).toBe(compared)
      expect(loadPricingRun(db, undefined, 99_999)).toBeNull()
    })

    it('gives nothing when the stored figures cannot be read, and names a strategy that is gone as unknown', async () => {
      await plant()
      const { db } = harness.database
      const stored = JSON.parse(db.select({ kpis: pipelineRuns.kpis }).from(pipelineRuns).where(eq(pipelineRuns.id, bench.runId())).get()?.kpis ?? '{}')
      const orphaned = { ...stored, strategies: [{ ...stored.strategies[0], strategy_config_id: 999 }], competitors: [{ ...stored.competitors[0], retailer_id: 999 }] }
      db.update(pipelineRuns).set({ kpis: JSON.stringify(orphaned) }).where(eq(pipelineRuns.id, bench.runId())).run()
      expect(loadPricingRun(db)).toMatchObject({ competitors: [{ retailerName: 'Unknown' }], strategies: [{ name: 'Unknown', isActive: false, actsOn: null }] })

      db.update(pipelineRuns).set({ kpis: '{"schema_version":0}' }).where(eq(pipelineRuns.id, bench.runId())).run()
      expect(loadPricingRun(db)).toBeNull()
    })

    it('still names a strategy whose settings cannot be read, without saying what it acts on', async () => {
      await plant()
      const { db } = harness.database
      db.update(strategyConfigs).set({ params: '{}' }).where(eq(strategyConfigs.id, strategyId('Match'))).run()

      expect(loadPricingRun(db)?.strategies.map((figures) => [figures.name, figures.actsOn])).toEqual([
        ['Match', null],
        ['Beat by 5%', ['exact']],
      ])
    })
  })

  describe('loadComparisonList', () => {
    const filters = (overrides: Partial<ComparisonFilters> = {}): ComparisonFilters => ({ runId: bench.runId(), view: 'all', sort: 'gap_desc', page: 1, ...overrides })
    const titles = (overrides: Partial<ComparisonFilters> = {}, pageSize = PAGE_SIZE) => loadComparisonList(harness.database.db, filters(overrides), pageSize).rows.map((row) => row.product.title)

    it('counts the rows of each view', async () => {
      await plant()

      const list = loadComparisonList(harness.database.db, filters(), PAGE_SIZE)

      expect(list.counts).toEqual({ all: 5, compared: 2, cheaper: 1, parity: 0, pricier: 1, shown_only: 1, not_compared: 2 })
      expect(list).toMatchObject({ matching: 5, page: 1, pageCount: 1 })
    })

    it('lists the rows of a view in the order asked for, rows without a gap last', async () => {
      await plant()

      // Gaps: similar +100%, dearer +11.11%, cheaper -11.11%; two rows have none.
      expect(titles()).toEqual(['C similar', 'B dearer', 'A cheaper', 'D unmatched', 'E underwater'])
      expect(titles({ sort: 'gap_asc' })).toEqual(['A cheaper', 'B dearer', 'C similar', 'D unmatched', 'E underwater'])
      expect(titles({ sort: 'title' })).toEqual(['A cheaper', 'B dearer', 'C similar', 'D unmatched', 'E underwater'])
      expect(titles({ view: 'compared' })).toEqual(['B dearer', 'A cheaper'])
      expect(titles({ view: 'cheaper' })).toEqual(['A cheaper'])
      expect(titles({ view: 'pricier' })).toEqual(['B dearer'])
      expect(titles({ view: 'parity' })).toEqual([])
      expect(titles({ view: 'shown_only' })).toEqual(['C similar'])
      expect(titles({ view: 'not_compared' })).toEqual(['D unmatched', 'E underwater'])
    })

    it('gives one page at a time, and the last page for a page past the end', async () => {
      await plant()
      const { db } = harness.database

      expect(loadComparisonList(db, filters({ sort: 'title' }), 2)).toMatchObject({ matching: 5, page: 1, pageCount: 3 })
      expect(titles({ sort: 'title', page: 2 }, 2)).toEqual(['C similar', 'D unmatched'])
      expect(loadComparisonList(db, filters({ sort: 'title', page: 99 }), 2)).toMatchObject({ page: 3, rows: [{ product: { title: 'E underwater' } }] })
      expect(loadComparisonList(db, filters({ page: 0 }), 2).page).toBe(1)
    })

    it('gives each row with its match, the other product and both readings', async () => {
      const planted = await plant()

      const row = loadComparisonList(harness.database.db, filters({ view: 'pricier' }), PAGE_SIZE).rows[0]

      expect(row).toMatchObject({
        runId: bench.runId(),
        product: { id: planted.dearer.id, title: 'B dearer', externalId: planted.dearer.externalId, packCount: 4, isSimulated: true },
        competitorName: 'The Home Depot',
        match: { id: planted.sameMatch, type: 'exact', status: 'auto_accepted', confidence: 0.97, packRatioBps: 10_000 },
        target: { id: planted.sameItem.id, title: 'Their same item', packCount: 4, isSimulated: false },
        selfPriceCents: 1_000,
        competitorPriceCents: 900,
        competitorEquivPriceCents: 900,
        gapCents: 100,
        gapBps: 1_111,
        position: 'pricier',
        exclusionReason: null,
        details: { flags: ['competitor_promo'], competitor_regular_price_cents: 1_100 },
        // Our prices come from a hand-entered sheet and carry a date; the competitor's carry a moment.
        ours: { observationId: planted.ourDearer.id, observedAt: planted.ourDearer.observedAt, isDated: true, storeId: null, priceCents: 1_000, isPromo: false },
        theirs: { observationId: planted.theirSame.id, isDated: false, storeId: '6891', priceCents: 900, regularPriceCents: 1_100, isPromo: true, availability: 'in_stock' },
      })
      expect(row.ours?.source).toMatch(/^test:\/\/reading\//)
      expect(loadComparison(harness.database.db, row.id)).toEqual(row)
      expect(loadComparisonsByIds(harness.database.db, [row.id, 9_999])).toEqual(new Map([[row.id, row]]))
    })

    it('gives a row without a match or readings as such, and unreadable details as none', async () => {
      const planted = await plant()
      const { db } = harness.database
      db.update(comparisons).set({ details: '{' }).where(eq(comparisons.sourceProductId, planted.unmatched.id)).run()

      const row = loadComparisonList(db, filters({ view: 'not_compared' }), PAGE_SIZE).rows[0]

      expect(row).toMatchObject({ product: { title: 'D unmatched', isSimulated: false }, match: null, target: null, theirs: null, details: null, exclusionReason: 'no_match', position: 'not_comparable' })
      expect(loadComparison(db, 9_999)).toBeNull()
      expect(loadComparisonsByIds(db, [])).toEqual(new Map())
    })

    it('names the competitor’s product by the match, so it is shown even when no price of it was read', async () => {
      const ours = bench.ours({ title: 'F unpriced there' })
      bench.price(ours, { cents: 1_000 })
      const theirs = bench.theirs({ title: 'Never observed', pack: 6 })
      bench.pair(ours, theirs)
      await bench.compare()

      const { rows } = loadComparisonList(harness.database.db, { runId: bench.runId(), view: 'not_compared', sort: 'title', page: 1 }, PAGE_SIZE)

      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ exclusionReason: 'competitor_price_missing', theirs: null, competitorPriceCents: null, target: { id: theirs.id, title: 'Never observed', packCount: 6 } })
    })

    it('gives an empty list for a run with no comparisons', () => {
      expect(loadComparisonList(harness.database.db, filters(), PAGE_SIZE)).toEqual({
        counts: { all: 0, compared: 0, cheaper: 0, parity: 0, pricier: 0, shown_only: 0, not_compared: 0 },
        matching: 0,
        page: 1,
        pageCount: 1,
        rows: [],
      })
    })
  })

  describe('loadRecommendationList', () => {
    const filters = (overrides: Partial<RecommendationFilters> = {}): RecommendationFilters => ({ runId: bench.runId(), strategyConfigId: strategyId('Match'), view: 'all', sort: 'title', page: 1, ...overrides })
    const titles = (overrides: Partial<RecommendationFilters> = {}, pageSize = PAGE_SIZE) => loadRecommendationList(harness.database.db, filters(overrides), pageSize).rows.map((row) => row.product.title)

    it('counts the rows of each view for one strategy', async () => {
      await plant()

      const list = loadRecommendationList(harness.database.db, filters(), PAGE_SIZE)

      // Under Match: one cut, one raise (a floor correction), three holds.
      expect(list.counts).toEqual({ changes: 2, decrease: 1, increase: 1, hold: 3, all: 5 })
      expect(list).toMatchObject({ matching: 5, page: 1, pageCount: 1 })
      expect(loadRecommendationList(harness.database.db, filters({ strategyConfigId: 999 }), PAGE_SIZE)).toMatchObject({ counts: { all: 0 }, matching: 0, rows: [] })
    })

    it('lists the rows of a view in the order asked for', async () => {
      await plant()

      expect(titles()).toEqual(['A cheaper', 'B dearer', 'C similar', 'D unmatched', 'E underwater'])
      expect(titles({ view: 'changes' })).toEqual(['B dearer', 'E underwater'])
      expect(titles({ view: 'decrease' })).toEqual(['B dearer'])
      expect(titles({ view: 'increase' })).toEqual(['E underwater'])
      expect(titles({ view: 'hold' })).toEqual(['A cheaper', 'C similar', 'D unmatched'])
      // Weekly effect: -$10.10, +$4.20, then the hold with a cost at $0.00; the two holds without a cost have none and go last.
      expect(titles({ sort: 'effect' })).toEqual(['B dearer', 'E underwater', 'A cheaper', 'C similar', 'D unmatched'])
      // Price change: -$1.01, +$0.42, and none on the three holds.
      expect(titles({ sort: 'change' })).toEqual(['B dearer', 'E underwater', 'A cheaper', 'C similar', 'D unmatched'])
      // Margin after: 15.13%, 33.26%, 37.5%; the two without a cost go last.
      expect(titles({ sort: 'margin' })).toEqual(['E underwater', 'B dearer', 'A cheaper', 'C similar', 'D unmatched'])
    })

    it('gives one page at a time', async () => {
      await plant()

      expect(loadRecommendationList(harness.database.db, filters(), 2)).toMatchObject({ matching: 5, page: 1, pageCount: 3 })
      expect(titles({ page: 3 }, 2)).toEqual(['E underwater'])
      expect(titles({ page: 99 }, 2)).toEqual(['E underwater'])
    })

    it('gives each row with the competitor price it rests on and the constraints that shaped it', async () => {
      const planted = await plant()

      const [row] = loadRecommendationList(harness.database.db, filters({ view: 'decrease' }), PAGE_SIZE).rows

      expect(row).toMatchObject({
        runId: bench.runId(),
        strategyConfigId: strategyId('Match'),
        comparisonId: bench.comparisonOf(planted.dearer)?.id,
        product: { id: planted.dearer.id, title: 'B dearer' },
        currentPriceCents: 1_000,
        competitorEquivPriceCents: 900,
        matchType: 'exact',
        targetPriceCents: 900,
        recommendedPriceCents: 899,
        action: 'decrease',
        reasonCode: 'match_competitor',
        status: 'proposed',
        unitCostCents: 600,
        marginBeforeBps: 4_000,
        marginAfterBps: 3_326,
        estWeeklyMarginDeltaCents: -1_010,
        constraints: { steps: [{ code: 'price_ending', before_cents: 900, after_cents: 899 }], flags: ['competitor_promo'], floor_price_cents: 706 },
      })
    })
  })

  describe('a hold in the list', () => {
    it('says what kind of match it rests on, so the page can say why the strategy leaves it alone', async () => {
      await plant()

      const rows = loadRecommendationList(harness.database.db, { runId: bench.runId(), strategyConfigId: strategyId('Match'), view: 'hold', sort: 'title', page: 1 }, PAGE_SIZE).rows

      expect(rows.map((row) => [row.product.title, row.reasonCode, row.matchType, row.competitorEquivPriceCents])).toEqual([
        // The pack of eight at $18.00 is $9.00 for our four: compared, shown, and not acted on.
        ['A cheaper', 'match_type_not_allowed', 'equivalent', 900],
        ['C similar', 'match_type_not_allowed', 'comparable', 500],
        ['D unmatched', 'no_match', null, null],
      ])
    })
  })

  describe('loadRecommendationDetail', () => {
    it('gives a recommendation with the comparison, the cost row and the strategy it was derived from', async () => {
      const planted = await plant()
      const { db } = harness.database
      const row = bench.recommendationOf(planted.dearer, strategyId('Match'))

      const detail = loadRecommendationDetail(db, row?.id ?? 0)

      expect(detail).toMatchObject({
        recommendation: { id: row?.id, recommendedPriceCents: 899 },
        strategy: { id: strategyId('Match'), name: 'Match', strategyType: 'match', isActive: true, params: { floor_margin_bps: 1_500, max_change_bps: 1_500, eligible_match_types: ['exact'], hold_price_in_doubt: true } },
        comparison: { id: row?.comparisonId, match: { id: planted.sameMatch }, ours: { observationId: planted.ourDearer.id }, theirs: { observationId: planted.theirSame.id } },
        cost: { unitCostCents: 600, weeklyUnits: 10, basisPriceCents: 1_200, generatedAt: harness.now() },
      })
    })

    it('gives a hold with no cost and unreadable settings as such, and nothing for a row that does not exist', async () => {
      const planted = await plant()
      const { db } = harness.database
      const row = bench.recommendationOf(planted.unmatched, strategyId('Match'))
      db.update(strategyConfigs).set({ params: '{}' }).where(eq(strategyConfigs.id, strategyId('Match'))).run()
      db.update(priceRecommendations).set({ constraintsApplied: 'x' }).where(eq(priceRecommendations.id, row?.id ?? 0)).run()

      expect(loadRecommendationDetail(db, row?.id ?? 0)).toMatchObject({
        recommendation: { action: 'hold', reasonCode: 'no_match', constraints: null },
        strategy: { name: 'Match', params: null },
        comparison: { match: null, exclusionReason: 'no_match' },
        cost: null,
      })
      expect(loadRecommendationDetail(db, 9_999)).toBeNull()
    })

    it('gives a recommendation of a run that compared nothing without a comparison', async () => {
      const ours = bench.ours()
      bench.price(ours, { cents: 1_000 })
      // The compare step ended without a row to its name, as it does for a run with no competitor in it.
      bench.endJob(bench.jobOf('compare'), 'succeeded')
      await bench.recommend()
      const row = bench.recommendationOf(ours, strategyId('Match'))

      expect(loadRecommendationDetail(harness.database.db, row?.id ?? 0)).toMatchObject({ recommendation: { comparisonId: null, competitorEquivPriceCents: null, reasonCode: 'no_current_price' }, comparison: null })
    })
  })

  describe('loadRecommendationExport', () => {
    it('gives every row of the strategy in the order of the products, each with its comparison and weekly units', async () => {
      const planted = await plant()

      const exported = loadRecommendationExport(harness.database.db, bench.runId(), strategyId('Beat by 5%'), 100)

      expect(exported.isCutShort).toBe(false)
      expect(exported.rows.map((row) => [row.recommendation.product.title, row.recommendation.action, row.weeklyUnits, row.comparison?.target?.id ?? null])).toEqual([
        ['A cheaper', 'hold', 30, expect.any(Number)],
        ['B dearer', 'decrease', 10, planted.sameItem.id],
        ['C similar', 'hold', null, expect.any(Number)],
        ['D unmatched', 'hold', null, null],
        ['E underwater', 'increase', 10, null],
      ])
      expect(exported.rows.every((row) => row.recommendation.strategyConfigId === strategyId('Beat by 5%'))).toBe(true)
    })

    it('says so when there are more rows than the limit', async () => {
      await plant()

      const exported = loadRecommendationExport(harness.database.db, bench.runId(), strategyId('Match'), 2)

      expect(exported.isCutShort).toBe(true)
      expect(exported.rows.map((row) => row.recommendation.product.title)).toEqual(['A cheaper', 'B dearer'])
    })
  })
})
