import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MATCH_ALGORITHM_VERSION } from '@/core/match/types'
import type { Verdict } from '@/core/match/verdict'
import type { Match } from '@/db/repositories/matches'
import { createLogger } from '@/lib/logger'
import { StageInterrupt } from '@/pipeline/stage'
import type { Adjudicator } from '@/pipeline/stages/adjudication'
import { createMatchStage } from '@/pipeline/stages/match'
import { createMatchBench, type MatchBench } from './match-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

/** A version the stored pairs were not made with, as after a change to the rules. */
const NEXT_VERSION = MATCH_ALGORITHM_VERSION + 1
const MAX_8 = 'Energizer MAX Alkaline AA Batteries (8-Pack)'
const MAX_24 = 'MAX AA Batteries (24-Pack), Double A Alkaline Batteries'
const COPPERTOP_8 = 'Coppertop AA Alkaline Batteries (8-Pack)'
const COIN_OURS = 'Duracell CR2032 Lithium Coin Batteries (4-Pack)'
const COIN_THEIRS = 'CR2032 3-Volt Lithium Coin Battery with Child Safety Features (4-Pack)'

const verdict = (overrides: Partial<Verdict> = {}): Verdict => ({
  relationship: 'exact', confidence: 0.95, source_size: 'CR2032', target_size: 'CR2032', source_pack_count: 4, target_pack_count: 4,
  differences: [], rationale: 'Same coin cell in the same count.', ...overrides,
})

describe('match stage', () => {
  let harness: StageHarness
  let bench: MatchBench

  beforeEach(() => {
    harness = createStageHarness()
    bench = createMatchBench(harness)
  })
  afterEach(() => harness.destroy())

  const rerun = (overrides = {}) => {
    harness.advance()
    return bench.match(overrides)
  }

  it('pairs our products with the competitor\'s by rule, and stores why', async () => {
    const ours = bench.ours({ title: MAX_8, model: 'E91BP-8' })
    const sameModel = bench.theirs({ title: 'MAX AA Batteries (8-Pack), Double A Alkaline Batteries', model: 'E91BP8' })
    const otherPack = bench.theirs({ title: MAX_24 })
    const otherBrand = bench.theirs({ title: COPPERTOP_8, brand: 'Duracell' })
    bench.theirs({ title: 'MAX AAA Batteries (8-Pack), Triple A Alkaline Batteries' })
    bench.theirs({ title: 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries' })

    const result = await bench.match()

    expect(result).toMatchObject({
      status: 'succeeded',
      stats: { our_products: 1, their_products: 5, pairs: 3, pairs_written: 3, pairs_unchanged: 0, match_exact: 1, match_equivalent: 1, match_comparable: 1, auto_accepted: 3, to_review: 0, sent_to_adjudicator: 0 },
    })
    expect(bench.all()).toHaveLength(3)
    // Every compared product has a brand here, so nothing is said about brands.
    expect(result.stats).not.toHaveProperty('no_brand')
    expect(bench.pair(ours, sameModel)).toMatchObject({ matchType: 'exact', method: 'brand_model', confidence: 0.97, status: 'auto_accepted', packRatioBps: 10_000, algorithmVersion: MATCH_ALGORITHM_VERSION, reviewReason: null, llmCallId: null, needsRecheck: false })
    expect(bench.pair(ours, otherPack)).toMatchObject({ matchType: 'equivalent', method: 'attributes', confidence: 0.9, packRatioBps: 30_000 })
    expect(bench.pair(ours, otherBrand)).toMatchObject({ matchType: 'comparable', confidence: 0.7, status: 'auto_accepted' })
    const evidence = bench.evidenceOf(bench.pair(ours, sameModel)!)
    expect(evidence).toMatchObject({ rule: 'R2', verdict: null, decided_on: null, source: { brand: 'energizer', model: 'E91BP8', size: 'AA', pack_count: 8, product_line: 'max' }, target: { model: 'E91BP8', pack_count: 8 } })
  })

  it('pairs a product with no known brand with nothing by its attributes, and counts it', async () => {
    const ours = bench.ours({ title: 'Energizer CR2016 Lithium Coin Batteries (2-Pack)' })
    const noBrand = bench.theirs({ title: '2016 Batteries (2 Pack), 3V Lithium Coin Batteries', brand: null })
    const otherBrand = bench.theirs({ title: 'CR2016 3-Volt Lithium Coin Battery (2-Pack)', brand: 'Duracell' })
    // Set aside, so its missing brand costs nothing and is not counted.
    bench.theirs({ title: 'Recharge Value Charger for NiMH Rechargeable AA and AAA Batteries', brand: null })

    const result = await bench.match()

    // It is not known to be another brand, so it is no comparable: it may be our own brand under a title that names none.
    expect(bench.pair(ours, noBrand)).toBeNull()
    expect(bench.pair(ours, otherBrand)).toMatchObject({ matchType: 'comparable', status: 'auto_accepted' })
    expect(result).toMatchObject({ status: 'succeeded', stats: { pairs: 1, match_comparable: 1, no_brand: 1 } })
  })

  it('writes nothing when it runs again over unchanged products', async () => {
    bench.ours({ title: MAX_8 })
    bench.theirs({ title: MAX_24 })
    bench.theirs({ title: COPPERTOP_8, brand: 'Duracell' })
    bench.ours({ title: COIN_OURS, brand: 'Duracell' })
    bench.theirs({ title: COIN_THEIRS, brand: 'Duracell' })
    await bench.match()
    const before = bench.all()

    const again = await rerun()

    expect(again).toMatchObject({ status: 'succeeded', stats: { pairs: 3, pairs_written: 0, pairs_unchanged: 3, superseded: 0, to_recheck: 0 } })
    expect(bench.all()).toEqual(before)
  })

  it('rewrites every pair it owns when the algorithm version changes', async () => {
    const ours = bench.ours({ title: MAX_8 })
    const theirs = bench.theirs({ title: MAX_24 })
    await bench.match()
    const result = await rerun({ version: NEXT_VERSION })
    expect(result.stats).toMatchObject({ pairs_written: 1, pairs_unchanged: 0 })
    expect(bench.pair(ours, theirs)).toMatchObject({ algorithmVersion: NEXT_VERSION, updatedAt: harness.now() })
  })

  it('sends a pair to a person when a product has an assumed pack count, and an identifier match the attributes contradict', async () => {
    const single = bench.ours({ title: 'Energizer MAX Alkaline 9V Battery' })
    const nine = bench.theirs({ title: 'MAX 9V Battery, 9-Volt Alkaline Battery' })
    const ours = bench.ours({ title: MAX_8, upc: '00039800011329' })
    const wrongSize = bench.theirs({ title: 'MAX AAA Batteries (8-Pack), Triple A Alkaline Batteries', upc: '00039800011329' })

    const result = await bench.match()

    expect(bench.pair(single, nine)).toMatchObject({ matchType: 'exact', status: 'needs_review', reviewReason: 'assumed_pack_count' })
    expect(bench.pair(ours, wrongSize)).toMatchObject({ matchType: 'exact', method: 'upc', confidence: 1, status: 'needs_review', reviewReason: 'normalization_conflict' })
    expect(result.stats).toMatchObject({ to_review: 2, review_assumed_pack_count: 1, review_normalization_conflict: 1 })
  })

  describe('pairs the rules cannot settle', () => {
    const plantCoins = () => [bench.ours({ title: COIN_OURS, brand: 'Duracell' }), bench.theirs({ title: COIN_THEIRS, brand: 'Duracell' })] as const

    it('wait for a person when there is no adjudicator, and the stage still succeeds', async () => {
      const [ours, theirs] = plantCoins()
      const result = await bench.match()
      expect(result).toMatchObject({ status: 'succeeded', stats: { pairs: 1, sent_to_adjudicator: 1, adjudicated: 0, to_review: 1, match_undetermined: 1, review_llm_unavailable: 1 } })
      expect(bench.pair(ours, theirs)).toMatchObject({ matchType: 'undetermined', confidence: 0, method: 'attributes', status: 'needs_review', reviewReason: 'llm_unavailable', llmCallId: null })
    })

    it('take a confident verdict, with the call it came from, and keep it on a second run', async () => {
      const [ours, theirs] = plantCoins()
      const llmCallId = bench.llmCall('abc')
      const asked: number[] = []
      const adjudicator: Adjudicator = async (pairs, options) => {
        asked.push(pairs.length)
        options.onProgress(pairs.length, pairs.length)
        expect(pairs[0]).toMatchObject({ source: { id: ours.id, title: COIN_OURS }, target: { id: theirs.id }, proposal: { rule: 'R5' } })
        expect(options.runId).toBeGreaterThan(0)
        return pairs.map(() => ({ adjudication: { kind: 'verdict', verdict: verdict() }, llmCallId }))
      }

      const result = await bench.match({ adjudicator })

      expect(result).toMatchObject({ status: 'succeeded', stats: { sent_to_adjudicator: 1, adjudicated: 1, auto_accepted: 1, match_exact: 1, to_review: 0 } })
      expect(bench.pair(ours, theirs)).toMatchObject({ matchType: 'exact', confidence: 0.95, method: 'llm', status: 'auto_accepted', llmCallId, reviewReason: null })
      expect(bench.evidenceOf(bench.pair(ours, theirs)!).verdict).toEqual(verdict())
      const before = bench.all()
      expect((await rerun({ adjudicator })).stats).toMatchObject({ pairs_written: 0, pairs_unchanged: 1 })
      expect(bench.all()).toEqual(before)
      expect(asked).toEqual([1, 1])
    })

    it('keep a stored verdict when a later run gets no answer, until a product or the algorithm changes', async () => {
      const [ours, theirs] = plantCoins()
      const llmCallId = bench.llmCall('abc')
      const answered: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'verdict', verdict: verdict() }, llmCallId }))
      const stopped: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'unavailable', reason: 'budget_exhausted' }, llmCallId: null }))
      await bench.match({ adjudicator: answered })
      const before = bench.all()

      // No adjudicator at all, then one that was stopped short: the answer on file stands, and nothing is written.
      expect(await rerun()).toMatchObject({ status: 'succeeded', stats: { pairs_written: 0, pairs_unchanged: 1, adjudicated: 1, to_review: 0 } })
      expect(await rerun({ adjudicator: stopped })).toMatchObject({ status: 'succeeded', stats: { pairs_written: 0, pairs_unchanged: 1 } })
      expect(bench.all()).toEqual(before)

      // The answer was about the products as they were. Once one reads differently it no longer applies.
      bench.retitle(theirs, 'CR2032 3-Volt Lithium Coin Battery with Child Safety Features (6-Pack)')
      expect((await rerun()).stats).toMatchObject({ pairs_written: 1, adjudicated: 0, review_llm_unavailable: 1 })
      expect(bench.pair(ours, theirs)).toMatchObject({ method: 'attributes', matchType: 'undetermined', status: 'needs_review', llmCallId: null })
      expect(bench.evidenceOf(bench.pair(ours, theirs)!).verdict).toBeNull()
    })

    it('do not carry a stored verdict over to a new algorithm version', async () => {
      const [ours, theirs] = plantCoins()
      const answered: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'verdict', verdict: verdict() }, llmCallId: null }))
      await bench.match({ adjudicator: answered })
      expect((await rerun({ version: NEXT_VERSION })).stats).toMatchObject({ pairs_written: 1, adjudicated: 0 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_unavailable', algorithmVersion: NEXT_VERSION })
    })

    it('count a pair the adjudicator returned no answer for as a failed call, not as having no adjudicator', async () => {
      const [ours, theirs] = plantCoins()
      const other = bench.theirs({ title: 'CR2032 3-Volt Lithium Coin Battery (6-Pack)', brand: 'Duracell' })
      const short: Adjudicator = async (pairs) => pairs.slice(0, 1).map(() => ({ adjudication: { kind: 'verdict', verdict: verdict() }, llmCallId: null }))
      const result = await bench.match({ adjudicator: short })
      expect(result).toMatchObject({ status: 'partial', errorCode: 'adjudication_incomplete', stats: { sent_to_adjudicator: 2, adjudicated: 1, review_llm_error: 1 } })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'auto_accepted' })
      expect(bench.pair(ours, other)).toMatchObject({ status: 'needs_review', reviewReason: 'llm_error' })
    })

    it('are rejected on a confident not-a-match, and sent to a person on a cross-check failure', async () => {
      const [ours, theirs] = plantCoins()
      const other = bench.theirs({ title: 'CR2032 3-Volt Lithium Coin Battery (6-Pack)', brand: 'Duracell' })
      const adjudicator: Adjudicator = async (pairs) =>
        pairs.map((pair) => ({
          adjudication: { kind: 'verdict', verdict: pair.target.id === other.id ? verdict({ relationship: 'equivalent', target_pack_count: 2 }) : verdict({ relationship: 'not_match', confidence: 0.96 }) },
          llmCallId: null,
        }))

      const result = await bench.match({ adjudicator })

      expect(bench.pair(ours, theirs)).toMatchObject({ matchType: 'undetermined', method: 'llm', status: 'auto_rejected', confidence: 0.96 })
      expect(bench.pair(ours, other)).toMatchObject({ matchType: 'equivalent', status: 'needs_review', reviewReason: 'llm_cross_check' })
      expect(result.stats).toMatchObject({ auto_rejected: 1, to_review: 1, match_undetermined: 0, match_equivalent: 1, review_llm_cross_check: 1 })
    })

    it('end the job with a warning when the adjudicator was stopped short, and are answered by a later run', async () => {
      const [ours, theirs] = plantCoins()
      const stopped: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'unavailable', reason: 'budget_exhausted' }, llmCallId: null }))

      const result = await bench.match({ adjudicator: stopped })

      expect(result).toMatchObject({ status: 'partial', errorCode: 'adjudication_incomplete', stats: { review_budget_exhausted: 1 } })
      expect(result.errorDetail).toContain('1 of 1 pairs')
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'needs_review', reviewReason: 'budget_exhausted', matchType: 'undetermined' })

      const answered: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'verdict', verdict: verdict() }, llmCallId: null }))
      expect(await rerun({ adjudicator: answered })).toMatchObject({ status: 'succeeded', stats: { pairs_written: 1 } })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'auto_accepted', matchType: 'exact', method: 'llm' })
    })
  })

  describe('what a person decided', () => {
    it('is never rewritten by a run, whatever the run would have stored', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const approved = bench.theirs({ title: MAX_24 })
      const rejected = bench.theirs({ title: COPPERTOP_8, brand: 'Duracell' })
      await bench.match()
      harness.advance()
      const first = bench.review(bench.pair(ours, approved)!, 'approve', { matchType: 'exact', note: 'Same cells, bigger box' })
      const second = bench.review(bench.pair(ours, rejected)!, 'reject')
      expect(first).toMatchObject({ status: 'approved', matchType: 'exact', reviewNote: 'Same cells, bigger box', reviewedAt: harness.now() })
      expect(second).toMatchObject({ status: 'rejected', matchType: 'comparable' })

      // A new algorithm version rewrites every pair a run owns. These two are not a run's.
      const result = await rerun({ version: NEXT_VERSION })

      expect(result.stats).toMatchObject({ pairs: 2, pairs_written: 0, decisions_kept: 2, to_recheck: 0, superseded: 0 })
      expect(bench.pair(ours, approved)).toEqual(first)
      expect(bench.pair(ours, rejected)).toEqual(second)
    })

    it('is not asked about again, and is not counted as waiting', async () => {
      const ours = bench.ours({ title: COIN_OURS, brand: 'Duracell' })
      const decided = bench.theirs({ title: COIN_THEIRS, brand: 'Duracell' })
      const open = bench.theirs({ title: 'CR2032 3-Volt Lithium Coin Battery (6-Pack)', brand: 'Duracell' })
      expect((await bench.match()).stats).toMatchObject({ pairs: 2, sent_to_adjudicator: 2, to_review: 2 })
      harness.advance()
      const approved = bench.review(bench.pair(ours, decided)!, 'approve', { matchType: 'exact' })

      // An answer for a pair a person decided could never be stored: asking would be paying for nothing.
      const asked: number[][] = []
      const stopped: Adjudicator = async (pairs) => {
        asked.push(pairs.map((pair) => pair.target.id))
        return pairs.map(() => ({ adjudication: { kind: 'unavailable', reason: 'budget_exhausted' }, llmCallId: null }))
      }
      const result = await rerun({ adjudicator: stopped })

      expect(asked).toEqual([[open.id]])
      expect(result).toMatchObject({ status: 'partial', stats: { pairs: 2, decisions_kept: 1, sent_to_adjudicator: 1, to_review: 1, match_undetermined: 1, review_budget_exhausted: 1 } })
      expect(result.errorDetail).toContain('1 of 1 pairs')
      expect(bench.pair(ours, decided)).toEqual(approved)

      // Once every pair is decided nothing waits, nothing is asked, and the step is simply done.
      harness.advance()
      bench.review(bench.pair(ours, open)!, 'reject')
      const settled = await rerun({ adjudicator: stopped })
      expect(asked).toHaveLength(1)
      expect(settled).toMatchObject({ status: 'succeeded', stats: { pairs: 2, decisions_kept: 2, sent_to_adjudicator: 0, to_review: 0, match_undetermined: 0 } })
      expect(settled.stats).not.toHaveProperty('review_budget_exhausted')
      expect((await rerun()).stats).not.toHaveProperty('review_llm_unavailable')
    })

    it('comes back to the queue, still decided, when a value it rested on changes', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const theirs = bench.theirs({ title: MAX_24 })
      await bench.match()
      harness.advance()
      const approved = bench.review(bench.pair(ours, theirs)!, 'approve')
      expect(bench.evidenceOf(approved).decided_on).toEqual({
        source: { brand: 'energizer', size: 'AA', chemistry: 'alkaline', pack_count: 8, product_line: 'max' },
        target: { brand: 'energizer', size: 'AA', chemistry: 'alkaline', pack_count: 24, product_line: 'max' },
        was: { status: 'auto_accepted', match_type: 'equivalent' },
      })
      expect((await rerun()).stats).toMatchObject({ to_recheck: 0, decisions_kept: 1 })

      bench.retitle(theirs, 'MAX AA Batteries (16-Pack), Double A Alkaline Batteries')
      const result = await rerun()

      expect(result.stats).toMatchObject({ to_recheck: 1, pairs_written: 0 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'approved', matchType: 'equivalent', needsRecheck: true, evidence: approved.evidence, reviewedAt: approved.reviewedAt, packRatioBps: 30_000 })
      // Flagged once: the next run has nothing to add.
      const flagged = bench.pair(ours, theirs)
      expect((await rerun()).stats).toMatchObject({ to_recheck: 0 })
      expect(bench.pair(ours, theirs)).toEqual(flagged)

      // Deciding again clears the flag and records the new values.
      harness.advance()
      const again = bench.review(flagged!, 'approve')
      expect(again.needsRecheck).toBe(false)
      expect(bench.evidenceOf(again).decided_on?.target.pack_count).toBe(16)
      expect((await rerun()).stats).toMatchObject({ to_recheck: 0 })
    })

    it('made while a run was working is not overwritten, superseded or flagged by that run', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const kept = bench.theirs({ title: MAX_24 })
      const dropped = bench.theirs({ title: 'MAX AA Batteries (16-Pack), Double A Alkaline Batteries' })
      const coinOurs = bench.ours({ title: COIN_OURS, brand: 'Duracell' })
      bench.theirs({ title: COIN_THEIRS, brand: 'Duracell' })
      await bench.match()
      bench.review(bench.pair(ours, kept)!, 'approve')
      bench.retitle(kept, 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries')
      bench.retitle(dropped, 'MAX AAA Batteries (16-Pack), Triple A Alkaline Batteries')
      harness.advance()
      // The adjudicator is asked after the run has read the stored pairs' products and before it writes: a person decides in between.
      let decided: readonly Match[] = []
      const whileItWorks: Adjudicator = async (pairs) => {
        decided = [bench.review(bench.pair(ours, kept)!, 'reject'), bench.review(bench.pair(ours, dropped)!, 'approve'), bench.review(bench.pair(coinOurs, pairs[0].target)!, 'approve', { matchType: 'exact' })]
        return pairs.map(() => ({ adjudication: { kind: 'unavailable', reason: 'llm_refused' }, llmCallId: null }))
      }

      const result = await bench.match({ adjudicator: whileItWorks, version: NEXT_VERSION })

      expect(result.stats).toMatchObject({ pairs_written: 0, superseded: 0, to_recheck: 0, decisions_kept: 2 })
      expect(decided.map((match) => bench.all().find((row) => row.id === match.id))).toEqual(decided)
    })

    it('is flagged when a product stops matching altogether, and is never superseded', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const theirs = bench.theirs({ title: MAX_24 })
      await bench.match()
      bench.review(bench.pair(ours, theirs)!, 'reject')
      bench.retitle(theirs, 'MAX AAA Batteries (24-Pack), Triple A Alkaline Batteries')
      const result = await rerun()
      expect(result.stats).toMatchObject({ pairs: 0, superseded: 0, to_recheck: 1 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'rejected', needsRecheck: true })
    })
  })

  describe('a pair the matching no longer produces', () => {
    it('is superseded, not deleted, and comes back when it is produced again', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const theirs = bench.theirs({ title: MAX_24 })
      await bench.match()

      bench.retitle(theirs, 'MAX AAA Batteries (24-Pack), Triple A Alkaline Batteries')
      const gone = await rerun()
      expect(gone.stats).toMatchObject({ pairs: 0, superseded: 1 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'superseded', matchType: 'equivalent', updatedAt: harness.now() })
      const superseded = bench.all()
      expect((await rerun()).stats).toMatchObject({ superseded: 0, pairs_written: 0 })
      expect(bench.all()).toEqual(superseded)

      bench.retitle(theirs, MAX_24)
      const back = await rerun()
      expect(back.stats).toMatchObject({ pairs: 1, pairs_written: 1 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'auto_accepted', matchType: 'equivalent' })
      expect(bench.all()).toHaveLength(1)
    })

    it('is kept when its product was delisted: the rules did not run for it', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const theirs = bench.theirs({ title: MAX_24 })
      await bench.match()
      const before = bench.pair(ours, theirs)
      bench.setProduct(theirs, { status: 'delisted' })
      const result = await rerun()
      expect(result.stats).toMatchObject({ pairs: 0, superseded: 0, their_products: 0 })
      expect(bench.pair(ours, theirs)).toEqual(before)
    })

    it('is superseded when its product is now sold by a third party', async () => {
      const ours = bench.ours({ title: MAX_8 })
      const theirs = bench.theirs({ title: MAX_24 })
      await bench.match()
      bench.setProduct(theirs, { sellerType: 'third_party' })
      expect((await rerun()).stats).toMatchObject({ superseded: 1, their_products: 0 })
      expect(bench.pair(ours, theirs)).toMatchObject({ status: 'superseded' })
    })
  })

  describe('the job', () => {
    it('writes in batches, stops between them when cancelled, and writes nothing once the job is lost', async () => {
      bench.ours({ title: MAX_8 })
      for (const pack of [4, 12, 16, 24, 36]) bench.theirs({ title: `MAX AA Batteries (${pack}-Pack), Double A Alkaline Batteries` })
      await bench.normalize()
      const job = bench.jobOf('match')
      let checks = 0
      const cancelAtThirdBatch = () => {
        checks += 1
        // Two checkpoints come before the first write.
        if (checks === 5) throw new StageInterrupt('cancel')
      }
      await expect(createMatchStage(bench.deps({ writeBatchSize: 2 }))(harness.context(job, { checkpoint: cancelAtThirdBatch }))).rejects.toThrow(StageInterrupt)
      expect(bench.all()).toHaveLength(4)

      const lost = new AbortController()
      lost.abort()
      await expect(createMatchStage(bench.deps())(harness.context(job, { signal: lost.signal }))).rejects.toThrow(StageInterrupt)
      expect(bench.all()).toHaveLength(4)
      // The next run finishes the work.
      expect((await bench.match()).stats).toMatchObject({ pairs: 5, pairs_written: 1, pairs_unchanged: 4 })
    })

    it('fails on a job with no run, and has nothing to pair when the run covers one retailer', async () => {
      const job = bench.jobOf('match')
      expect(await createMatchStage(bench.deps())(harness.context({ ...job, pipelineRunId: 999_999 }))).toMatchObject({ status: 'failed', errorCode: 'bad_job' })

      const logged: Record<string, unknown>[] = []
      const log = createLogger((line) => void logged.push(JSON.parse(line) as Record<string, unknown>))
      const onlyTheirs = JSON.stringify([{ stage: 'acquire', retailerId: harness.homeDepot.id, step: 'collect' }, { stage: 'match', retailerId: null, step: 'match' }])
      harness.database.sqlite.prepare("update pipeline_runs set config_snapshot = json_set(config_snapshot, '$.plan', json(?)) where id = ?").run(onlyTheirs, job.pipelineRunId)
      expect(await createMatchStage(bench.deps({ log }))(harness.context(job))).toEqual({ status: 'succeeded', stats: { pairs: 0 } })
      expect(logged).toMatchObject([{ event: 'match_skipped' }])
    })

    it('logs what it counted', async () => {
      bench.ours({ title: MAX_8 })
      bench.theirs({ title: MAX_24 })
      const logged: Record<string, unknown>[] = []
      await bench.match({ log: createLogger((line) => void logged.push(JSON.parse(line) as Record<string, unknown>)) })
      expect(logged).toMatchObject([{ event: 'match_done', self: 'lowes', competitor: 'homedepot', version: MATCH_ALGORITHM_VERSION, pairs: 1, match_equivalent: 1 }])
    })
  })
})
