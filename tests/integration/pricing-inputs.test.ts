import { desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findAcceptedMatches, findPricedProducts, findSelfObservations, type RunScope } from '@/db/queries/pricing-inputs'
import { createPriceObservationRepository, type PriceObservation } from '@/db/repositories/price-observations'
import { priceObservations, products } from '@/db/schema'
import { startRun } from '@/db/run-control'
import { createPricingBench, DAY_MS, type PricingBench } from './pricing-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

describe('pricing inputs', () => {
  let harness: StageHarness
  let bench: PricingBench
  const scope = (overrides: Partial<RunScope> = {}): RunScope => ({ selfRetailerId: harness.lowes.id, categoryId: bench.categoryId, runId: bench.runId(), asOf: harness.now(), ...overrides })

  /** The response behind a reading, parsed again by a newer parser and recorded under a run: the older reading is stamped as replaced. */
  const parseAgain = (reading: PriceObservation, cents: number, runId: number): PriceObservation => {
    const { db } = harness.database
    createPriceObservationRepository(db).record(
      {
        productId: reading.productId,
        snapshotId: reading.snapshotId,
        extractorVersion: reading.extractorVersion + 1,
        jobId: null,
        pipelineRunId: runId,
        observedAt: reading.observedAt,
        pageKind: reading.pageKind,
        price: { priceStatus: 'ok', priceCents: cents, regularPriceCents: null, isPromo: false, promoText: null, availability: 'in_stock' },
        storeId: reading.storeId,
        zipCode: null,
      },
      harness.now(),
    )
    const [newest] = db.select().from(priceObservations).where(eq(priceObservations.productId, reading.productId)).orderBy(desc(priceObservations.id)).limit(1).all()
    return newest
  }

  /** Another day's price from the sheet behind a reading: one sheet holds several days for an item. */
  const sameSheet = (reading: PriceObservation, cents: number, at: number): PriceObservation =>
    createPriceObservationRepository(harness.database.db).insert({
      productId: reading.productId,
      snapshotId: reading.snapshotId,
      extractorVersion: reading.extractorVersion,
      jobId: null,
      pipelineRunId: reading.pipelineRunId,
      observedAt: at,
      pageKind: reading.pageKind,
      price: { priceStatus: 'ok', priceCents: cents, regularPriceCents: null, isPromo: false, promoText: null, availability: 'in_stock' },
      storeId: reading.storeId,
      zipCode: null,
    })

  beforeEach(() => {
    harness = createStageHarness()
    bench = createPricingBench(harness)
  })

  afterEach(() => {
    harness.destroy()
  })

  describe('findPricedProducts', () => {
    it('gives our products that are in scope and still sold, in the order they were added', () => {
      const first = bench.ours({ title: 'Kept', pack: 8 })
      bench.ours({ inScope: false })
      bench.ours({ inScope: null })
      bench.ours({ status: 'delisted' })
      bench.theirs()
      const last = bench.ours({ isSimulated: false, pack: null })

      const priced = findPricedProducts(harness.database.db, scope())

      expect(priced).toEqual([
        { id: first.id, externalId: first.externalId, title: 'Kept', packCount: 8, isSimulated: true, performanceTier: 'unknown' },
        { id: last.id, externalId: last.externalId, title: last.title, packCount: null, isSimulated: false, performanceTier: 'unknown' },
      ])
    })

    it('leaves out a product of another category', () => {
      const other = bench.ours()
      harness.database.db.update(products).set({ categoryId: null }).where(eq(products.id, other.id)).run()

      expect(findPricedProducts(harness.database.db, scope())).toEqual([])
    })

    it('reads the performance tier the normalizer stored, and takes missing or unreadable attributes as unknown', async () => {
      const premium = bench.ours({ title: 'Energizer Ultimate Lithium AA Batteries (4-Pack)' })
      const standard = bench.ours({ title: 'Energizer MAX AA Alkaline Batteries (8-Pack)' })
      await bench.normalize()
      const bare = bench.ours()
      const broken = bench.ours()
      harness.database.db.update(products).set({ attributes: JSON.stringify({ performance_tier: 'premium' }) }).where(eq(products.id, broken.id)).run()

      const tiers = new Map(findPricedProducts(harness.database.db, scope()).map((product) => [product.id, product.performanceTier]))

      expect(tiers.get(premium.id)).toBe('premium')
      expect(tiers.get(standard.id)).toBe('standard')
      expect(tiers.get(bare.id)).toBe('unknown')
      // Attributes that do not match their schema are not half-believed.
      expect(tiers.get(broken.id)).toBe('unknown')
    })
  })

  describe('findSelfObservations', () => {
    it('gives the readings of the run and of earlier runs, and none that a newer parse replaced', () => {
      const ours = bench.ours()
      // Typed in wrongly, then put right by a second sheet for the same day: the first entry is stamped and the second takes its place.
      const replaced = bench.price(ours, { cents: 1_100 })
      createPriceObservationRepository(harness.database.db).supersede(replaced.id, harness.now())
      const kept = bench.price(ours, { cents: 1_000 })
      bench.price(bench.ours({ inScope: false }), { cents: 900 })
      bench.price(bench.theirs(), { cents: 800 })

      const found = findSelfObservations(harness.database.db, scope())

      expect([...found.keys()]).toEqual([ours.id])
      expect(found.get(ours.id)).toEqual([
        { id: kept.id, pipelineRunId: bench.runId(), observedAt: kept.observedAt, pageKind: 'listing', priceCents: 1_000, regularPriceCents: null, isPromo: false, priceStatus: 'ok', availability: 'in_stock', storeId: null },
      ])
    })

    it('ignores what a later run collected', () => {
      const ours = bench.ours()
      const mine = bench.price(ours, { cents: 1_000 })
      const earlier = bench.runId()
      harness.endRun(earlier)
      const later = startRun(harness.database.db, 'batteries', harness.now() + 1).id
      bench.price(ours, { cents: 1_200, runId: later })

      expect(findSelfObservations(harness.database.db, scope({ runId: earlier })).get(ours.id)?.map((reading) => reading.id)).toEqual([mine.id])
      expect(findSelfObservations(harness.database.db, scope({ runId: later })).get(ours.id)).toHaveLength(2)
    })

    it('gives an ended run the readings it had: one that only a later run replaced stays, one its own newer parse replaced goes', () => {
      const observations = createPriceObservationRepository(harness.database.db)
      const ours = bench.ours()
      const entered = bench.price(ours, { cents: 1_000, at: harness.now() - 2 * DAY_MS })
      const misparsed = bench.price(ours, { cents: 9_999, at: harness.now() - DAY_MS })
      const ended = bench.runId()
      harness.endRun(ended)
      const endedAt = harness.now()
      harness.advance(DAY_MS)
      // A later run's sheet gives another price for the day of the first reading: the new entry is the later run's.
      const later = startRun(harness.database.db, 'batteries', harness.now()).id
      observations.supersede(entered.id, harness.now())
      const reentered = bench.price(ours, { cents: 1_200, at: entered.observedAt, runId: later })
      // The response behind the second reading is parsed again for the ended run, by a newer parser: the new reading is the ended run's own.
      const reparsed = parseAgain(misparsed, 1_100, ended)

      const ofEnded = findSelfObservations(harness.database.db, scope({ runId: ended, asOf: endedAt })).get(ours.id)
      const ofLater = findSelfObservations(harness.database.db, scope({ runId: later })).get(ours.id)

      // Never a reading together with the one that took its place.
      expect(ofEnded?.map((reading) => [reading.id, reading.priceCents])).toEqual([[entered.id, 1_000], [reparsed.id, 1_100]])
      expect(ofLater?.map((reading) => [reading.id, reading.priceCents])).toEqual([[reentered.id, 1_200], [reparsed.id, 1_100]])
    })

    it('keeps each day of a sheet that holds several days for a product, when a later run corrects one of them', () => {
      const observations = createPriceObservationRepository(harness.database.db)
      const ours = bench.ours()
      const firstDay = bench.price(ours, { cents: 1_000, at: harness.now() - 2 * DAY_MS })
      const secondDay = sameSheet(firstDay, 1_050, harness.now() - DAY_MS)
      const ended = bench.runId()
      harness.endRun(ended)
      const endedAt = harness.now()
      harness.advance(DAY_MS)
      const later = startRun(harness.database.db, 'batteries', harness.now()).id
      observations.supersede(firstDay.id, harness.now())
      const corrected = bench.price(ours, { cents: 1_200, at: firstDay.observedAt, runId: later })

      const ofEnded = findSelfObservations(harness.database.db, scope({ runId: ended, asOf: endedAt })).get(ours.id)
      const ofLater = findSelfObservations(harness.database.db, scope({ runId: later })).get(ours.id)

      // The second day of the same sheet is another reading, not the one that took the first day's place.
      expect(ofEnded?.map((reading) => [reading.id, reading.priceCents])).toEqual([[firstDay.id, 1_000], [secondDay.id, 1_050]])
      expect(ofLater?.map((reading) => [reading.id, reading.priceCents])).toEqual([[secondDay.id, 1_050], [corrected.id, 1_200]])
    })

    it('keeps a run its own reading when a run started after it replaced that reading while both were under way', () => {
      const observations = createPriceObservationRepository(harness.database.db)
      const ours = bench.ours()
      const mine = bench.price(ours, { cents: 1_000 })
      const first = bench.runId()
      // A run for another category starts while the first is still going, and its sheet gives another price for the same day.
      const second = startRun(harness.database.db, 'batteries-aa', harness.now()).id
      observations.supersede(mine.id, harness.now())
      const theirs = bench.price(ours, { cents: 1_200, at: mine.observedAt, runId: second })
      harness.advance()

      const ofFirst = findSelfObservations(harness.database.db, scope({ runId: first })).get(ours.id)
      const ofSecond = findSelfObservations(harness.database.db, scope({ runId: second })).get(ours.id)

      // The first run cannot see what replaced its reading, so it keeps the reading: it is never left with no price.
      expect(ofFirst?.map((reading) => [reading.id, reading.priceCents])).toEqual([[mine.id, 1_000]])
      expect(ofSecond?.map((reading) => [reading.id, reading.priceCents])).toEqual([[theirs.id, 1_200]])
    })

    it('ignores what a run started earlier read after the moment the run is judged at', () => {
      const ours = bench.ours()
      const first = bench.runId()
      // A run for another category starts while the first is still going, and ends before it.
      const second = startRun(harness.database.db, 'batteries-aa', harness.now()).id
      const had = bench.price(ours, { cents: 1_000, runId: second })
      harness.endRun(second)
      const endedAt = harness.now()
      harness.advance(DAY_MS)
      const after = bench.price(ours, { cents: 1_300, runId: first })

      const ofSecond = findSelfObservations(harness.database.db, scope({ runId: second, asOf: endedAt })).get(ours.id)
      const ofFirst = findSelfObservations(harness.database.db, scope({ runId: first })).get(ours.id)

      // A lower run number does not make a reading older: the first run made this one a day after the second run ended.
      expect(ofSecond?.map((reading) => reading.id)).toEqual([had.id])
      expect(ofFirst?.map((reading) => reading.id)).toEqual([after.id])
    })

    it('gives a run the price an earlier run read from a sheet for today, though a sheet dates its prices at noon and the run is judged before noon', () => {
      const ours = bench.ours()
      // One sheet, read by the first run an hour ago: last week's price, and today's, which a sheet dates three hours from now.
      const lastWeek = bench.price(ours, { cents: 990, at: harness.now() - 7 * DAY_MS })
      const today = sameSheet(lastWeek, 1_000, harness.now() + DAY_MS / 8)
      harness.endRun(bench.runId())
      const later = startRun(harness.database.db, 'batteries', harness.now() + 1).id

      const found = findSelfObservations(harness.database.db, scope({ runId: later, asOf: harness.now() + 1 })).get(ours.id)

      // The sheet was in hand before the later run began. The date written on a price does not hide it.
      expect(found?.map((reading) => [reading.id, reading.priceCents])).toEqual([[lastWeek.id, 990], [today.id, 1_000]])
    })

    it('takes a reading no run recorded only if it was made by the moment the run is judged at', () => {
      const ours = bench.ours()
      const before = bench.price(ours, { runId: null, at: harness.now() - DAY_MS })
      bench.price(ours, { runId: null, at: harness.now() + DAY_MS })

      expect(findSelfObservations(harness.database.db, scope()).get(ours.id)?.map((reading) => reading.id)).toEqual([before.id])
    })
  })

  describe('findAcceptedMatches', () => {
    it('gives the accepted pairs of each product at the competitor, with what compare needs to know about the other side', () => {
      const ours = bench.ours()
      const same = bench.theirs({ pack: 8 })
      const approved = bench.theirs({ pack: null, sellerType: 'third_party', status: 'delisted' })
      const sameId = bench.pair(ours, same, { confidence: 0.97 })
      const approvedId = bench.pair(ours, approved, { type: 'equivalent', status: 'approved', confidence: 0.4 })
      const reading = bench.price(same, { cents: 1_899, regularCents: 2_099, isPromo: true, availability: 'limited' })

      const found = findAcceptedMatches(harness.database.db, scope(), harness.homeDepot.id)

      expect([...found.keys()]).toEqual([ours.id])
      expect(found.get(ours.id)).toEqual([
        {
          matchId: sameId,
          targetProductId: same.id,
          matchType: 'exact',
          status: 'auto_accepted',
          confidence: 0.97,
          targetPackCount: 8,
          isTargetActive: true,
          isTargetThirdParty: false,
          observations: [{ id: reading.id, pipelineRunId: bench.runId(), observedAt: reading.observedAt, pageKind: 'listing', priceCents: 1_899, regularPriceCents: 2_099, isPromo: true, priceStatus: 'ok', availability: 'limited', storeId: '6891' }],
        },
        { matchId: approvedId, targetProductId: approved.id, matchType: 'equivalent', status: 'approved', confidence: 0.4, targetPackCount: null, isTargetActive: false, isTargetThirdParty: true, observations: [] },
      ])
    })

    it('leaves out pairs nobody accepted, pairs waiting for a second look, and pairs whose kind is not known', () => {
      const ours = bench.ours()
      bench.pair(ours, bench.theirs(), { status: 'needs_review' })
      bench.pair(ours, bench.theirs(), { status: 'rejected' })
      bench.pair(ours, bench.theirs(), { status: 'auto_rejected' })
      bench.pair(ours, bench.theirs(), { status: 'superseded' })
      bench.pair(ours, bench.theirs(), { needsRecheck: true })
      bench.pair(ours, bench.theirs(), { type: 'undetermined', status: 'approved' })
      const comparable = bench.pair(ours, bench.theirs(), { type: 'comparable' })
      bench.pair(bench.ours({ inScope: false }), bench.theirs())

      const found = findAcceptedMatches(harness.database.db, scope(), harness.homeDepot.id)

      expect([...found.values()].flat().map((match) => match.matchId)).toEqual([comparable])
    })

    it('gives nothing for a retailer that is not the competitor of the pairs', () => {
      const ours = bench.ours()
      bench.pair(ours, bench.theirs())

      expect(findAcceptedMatches(harness.database.db, scope(), harness.lowes.id).size).toBe(0)
    })

    it('bounds the competitor readings to the run as it does ours', () => {
      const ours = bench.ours()
      const theirs = bench.theirs()
      bench.pair(ours, theirs)
      const mine = bench.price(theirs, { cents: 1_000 })
      const earlier = bench.runId()
      harness.endRun(earlier)
      const later = startRun(harness.database.db, 'batteries', harness.now() + 1).id
      bench.price(theirs, { cents: 1_300, runId: later })

      const found = findAcceptedMatches(harness.database.db, scope({ runId: earlier }), harness.homeDepot.id)

      expect(found.get(ours.id)?.[0].observations.map((reading) => reading.id)).toEqual([mine.id])
    })

    it('gives an ended run the newer parse of a competitor response alone, once the response was parsed again for it', () => {
      const ours = bench.ours()
      const theirs = bench.theirs()
      bench.pair(ours, theirs)
      const misparsed = bench.price(theirs, { cents: 9_999 })
      const ended = bench.runId()
      harness.endRun(ended)
      const endedAt = harness.now()
      harness.advance(DAY_MS)
      const reparsed = parseAgain(misparsed, 900, ended)

      const found = findAcceptedMatches(harness.database.db, scope({ runId: ended, asOf: endedAt }), harness.homeDepot.id)

      expect(found.get(ours.id)?.[0].observations.map((reading) => [reading.id, reading.priceCents])).toEqual([[reparsed.id, 900]])
    })
  })
})
