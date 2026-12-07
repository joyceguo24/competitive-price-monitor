import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadCompareOverview, loadPriceSpread, ourRetailerName, productIdsInGroup } from '@/db/queries/compare-overview'
import { type ComparisonFilters, loadComparisonList } from '@/db/queries/comparison-list'
import { createRetailerRepository } from '@/db/repositories/retailers'
import { createPricingBench, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const HISTOGRAM = { widthBps: 500, limitBps: 3_000 }
const PAGE_SIZE = 50

describe('the Compare page overview', () => {
  let harness: StageHarness
  let bench: PricingBench

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  /** Two AA products of ours and a coin cell, each matched at the competitor; one AA also with another brand's. */
  const plant = async () => {
    const aa4 = bench.ours({ title: 'Energizer MAX AA Batteries (4-Pack)', pack: 4 })
    bench.price(aa4, { cents: 400 })
    const theirAa4 = bench.theirs({ title: 'Energizer MAX AA Batteries (4-Pack)', pack: 4 })
    bench.price(theirAa4, { cents: 500 })
    bench.pair(aa4, theirAa4, { confidence: 1 })
    const duracell = bench.theirs({ title: 'Duracell Coppertop AA Batteries (8-Pack)', pack: 8 })
    bench.price(duracell, { cents: 1_040 })
    bench.pair(aa4, duracell, { type: 'comparable', confidence: 0.7 })

    const aa20 = bench.ours({ title: 'Energizer MAX AA Batteries (20-Pack)', pack: 20 })
    bench.price(aa20, { cents: 1_600 })
    const theirAa24 = bench.theirs({ title: 'Energizer MAX AA Batteries (24-Pack)', pack: 24 })
    bench.price(theirAa24, { cents: 1_800 })
    bench.pair(aa20, theirAa24, { type: 'equivalent' })

    const coin = bench.ours({ title: 'Energizer 2032 Lithium Coin Batteries (2-Pack)', pack: 2 })
    bench.price(coin, { cents: 439 })
    const theirCoin = bench.theirs({ title: 'Energizer 2032 Lithium Coin Batteries (2-Pack)', pack: 2 })
    bench.price(theirCoin, { cents: 497 })
    bench.pair(coin, theirCoin, { confidence: 1 })

    await bench.normalize()
    expect(await bench.compare()).toMatchObject({ status: 'succeeded' })
    return { aa4, aa20, coin }
  }

  it('sets each size’s price per cell beside the competitor’s, and counts the gaps', async () => {
    await plant()
    const overview = loadCompareOverview(harness.database.db, bench.runId(), harness.homeDepot.id, HISTOGRAM)
    // AA: (100 + 80) / 2 = 90 a cell ours, (125 + 75) / 2 = 100 theirs; 2000 / 2000 = an index of 100.
    expect(overview.bySize).toEqual([
      { group: 'AA', products: 2, ourCellCents: 90, theirCellCents: 100, indexBps: 10_000 },
      { group: 'Coin and button', products: 1, ourCellCents: 220, theirCellCents: 249, indexBps: 8_833 },
    ])
    expect(overview.counted).toBe(3)
    expect(overview.histogram.reduce((sum, bin) => sum + bin.count, 0)).toBe(3)
    // -20%, +6.7% and -11.7%.
    expect(overview.histogram.find((bin) => bin.fromBps === -2_000)?.count).toBe(1)
    expect(overview.histogram.find((bin) => bin.fromBps === 500)?.count).toBe(1)
    expect(overview.histogram.find((bin) => bin.fromBps === -1_500)?.count).toBe(1)
  })

  it('narrows the table and its counts to one size', async () => {
    await plant()
    const all = loadComparisonList(harness.database.db, { runId: bench.runId(), view: 'all', sort: 'title', page: 1 }, PAGE_SIZE)
    expect(all.counts.all).toBe(3)
    const aa = loadComparisonList(harness.database.db, { runId: bench.runId(), view: 'all', sort: 'title', page: 1, sizes: ['AA'] }, PAGE_SIZE)
    expect(aa.counts.all).toBe(2)
    expect(aa.rows.map((row) => row.product.title)).toEqual(['Energizer MAX AA Batteries (20-Pack)', 'Energizer MAX AA Batteries (4-Pack)'])
    const none = loadComparisonList(harness.database.db, { runId: bench.runId(), view: 'all', sort: 'title', page: 1, sizes: ['D'] }, PAGE_SIZE)
    expect(none.counts.all).toBe(0)
  })

  it('narrows the table and its counts to products by id, alone or with a size, and to none for an empty list', async () => {
    const { aa4, coin } = await plant()
    const list = (filters: Pick<ComparisonFilters, 'sizes' | 'productIds'>) => loadComparisonList(harness.database.db, { runId: bench.runId(), view: 'all', sort: 'title', page: 1, ...filters }, PAGE_SIZE)
    const both = list({ productIds: [aa4.id, coin.id] })
    expect(both.counts.all).toBe(2)
    expect(both.rows.map((row) => row.product.title)).toEqual(['Energizer 2032 Lithium Coin Batteries (2-Pack)', 'Energizer MAX AA Batteries (4-Pack)'])
    expect(list({ productIds: [aa4.id, coin.id], sizes: ['AA'] }).rows.map((row) => row.product.id)).toEqual([aa4.id])
    expect(list({ productIds: [] })).toMatchObject({ counts: { all: 0 }, matching: 0, rows: [] })
  })

  it('finds our products in one of the profile’s groups, from their stored attributes', async () => {
    const { aa4, aa20, coin } = await plant()
    const { db } = harness.database
    expect(productIdsInGroup(db, bench.runId(), 'batteries', 'AA')).toEqual([aa4.id, aa20.id])
    expect(productIdsInGroup(db, bench.runId(), 'batteries', 'Coin and button')).toEqual([coin.id])
    expect(productIdsInGroup(db, bench.runId(), 'batteries', 'D')).toEqual([])
    // Another profile reads only records of its own: a battery's puts nothing in its groups.
    expect(productIdsInGroup(db, bench.runId(), 'trash_bags', 'AA')).toEqual([])
    // Only the run's own comparisons are looked at.
    expect(productIdsInGroup(db, bench.runId() + 1, 'batteries', 'AA')).toEqual([])
  })

  it('sets one product beside every product of the competitor it was matched with, each priced for our pack', async () => {
    const { aa4, aa20 } = await plant()
    const row = bench.comparisonOf(aa4)
    const spread = loadPriceSpread(harness.database.db, bench.runId(), row?.id ?? 0, harness.now())
    expect(spread?.ourPackCount).toBe(4)
    expect(spread?.entries.map((entry) => [entry.title, entry.isOurs, entry.matchType, entry.priceCents, entry.forOurPackCents])).toEqual([
      ['Energizer MAX AA Batteries (4-Pack)', true, null, 400, 400],
      ['Energizer MAX AA Batteries (4-Pack)', false, 'exact', 500, 500],
      // Another brand's 8-pack, priced for four cells.
      ['Duracell Coppertop AA Batteries (8-Pack)', false, 'comparable', 1_040, 520],
    ])
    const larger = loadPriceSpread(harness.database.db, bench.runId(), bench.comparisonOf(aa20)?.id ?? 0, harness.now())
    // Ours leads, as on the reference screens; the competitor's follow, cheapest first.
    expect(larger?.entries.map((entry) => entry.forOurPackCents)).toEqual([1_600, 1_500])
    expect(loadPriceSpread(harness.database.db, bench.runId(), 999_999, harness.now())).toBeNull()
    // A comparison of another run is not drawn under this one.
    expect(loadPriceSpread(harness.database.db, bench.runId() + 1, row?.id ?? 0, harness.now())).toBeNull()
  })

  it('names our retailer: the one switched on whose prices are ours', () => {
    expect(ourRetailerName(harness.database.db)).toBe("Lowe's")
    createRetailerRepository(harness.database.db).deactivate(harness.lowes.id, harness.now())
    expect(ourRetailerName(harness.database.db)).toBeNull()
  })
})
