import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import type { Evaluation, GoldenAnswer } from '@/core/match/golden'
import { describeScore, goldenFileSchema, scoreGoldenFile, type GoldenScore } from '@/core/match/golden-file'
import type { Verdict } from '@/core/match/verdict'
import { DbError } from '@/db/errors'
import { drawGoldenSample, goldenLabelsSchema, saveGoldenLabels } from '@/db/golden-set'
import { buildGoldenFile, loadGoldenPage } from '@/db/queries/golden-page'
import { createProductRepository, type Product } from '@/db/repositories/products'
import { goldenLabels, goldenSources } from '@/db/schema'
import { evaluateGoldenSet } from '@/pipeline/golden-evaluation'
import type { Adjudicator } from '@/pipeline/stages/adjudication'
import { createMatchBench, type MatchBench } from './match-helpers'
import { createStageHarness, type StageHarness } from './stage-helpers'

const SETTINGS = { confidence: DEFAULTS.match.confidence, comparableFanOut: DEFAULTS.match.comparableFanOut }
const MIN = DEFAULTS.match.minAutoConfidence

/** Both halves of a score added up: which half a product falls in depends on the draw. */
const whole = (score: GoldenScore, type: 'exact' | 'equivalent'): Pick<Evaluation['exact'], 'predicted' | 'correct' | 'expected'> =>
  [score.tuning, score.holdout].reduce((sum, half) => ({ predicted: sum.predicted + half[type].predicted, correct: sum.correct + half[type].correct, expected: sum.expected + half[type].expected }), { predicted: 0, correct: 0, expected: 0 })

describe('golden set', () => {
  let harness: StageHarness
  let bench: MatchBench
  let aa: Product
  let aaa: Product
  let coin: Product
  let samePack: Product
  let otherPack: Product
  let otherBrand: Product
  let theirCoin: Product
  let unrelated: Product

  beforeEach(async () => {
    harness = createStageHarness()
    bench = createMatchBench(harness)
    aa = bench.ours({ title: 'Energizer MAX AA Alkaline Batteries (8-Pack)', model: 'E91BP8' })
    aaa = bench.ours({ title: 'Energizer MAX AAA Alkaline Batteries (8-Pack)' })
    coin = bench.ours({ title: 'Duracell CR2032 Lithium Coin Batteries (4-Pack)', brand: 'Duracell' })
    samePack = bench.theirs({ title: 'MAX AA Batteries (8-Pack), Double A Alkaline Batteries', model: 'E91BP8' })
    otherPack = bench.theirs({ title: 'Energizer MAX AA Alkaline Batteries (24-Pack)' })
    otherBrand = bench.theirs({ title: 'Coppertop AA Alkaline Batteries (8-Pack)', brand: 'Duracell' })
    theirCoin = bench.theirs({ title: 'CR2032 3-Volt Lithium Coin Battery with Child Safety Features (4-Pack)', brand: 'Duracell' })
    unrelated = bench.theirs({ title: 'Rayovac High Energy D Alkaline Batteries (4-Pack)', brand: 'Rayovac' })
    await bench.normalize()
  })
  afterEach(() => harness.destroy())

  const db = () => harness.database.db
  const draw = (count = 40) => drawGoldenSample(db(), { count, seed: 7 }, harness.now())
  type Chosen = readonly (readonly [Product, GoldenAnswer])[]
  /** Sends exactly the answers given, as a crafted or stale form might. */
  const post = (source: Product, labels: Chosen) => saveGoldenLabels(db(), { sourceProductId: source.id, labels: labels.map(([target, choice]) => ({ targetProductId: target.id, choice })) }, harness.now())
  /** Saves as the page does: an answer for every candidate shown, "neither" unless chosen otherwise. */
  const save = (source: Product, chosen: Chosen) => {
    const answers = new Map(chosen.map(([target, choice]) => [target.id, choice]))
    const shown = loadGoldenPage(db(), source.id).current?.candidates ?? []
    saveGoldenLabels(db(), { sourceProductId: source.id, labels: shown.map((row) => ({ targetProductId: row.productId, choice: answers.get(row.productId) ?? ('neither' as const) })) }, harness.now())
  }
  const refused = (attempt: () => void): string => {
    try {
      attempt()
    } catch (error) {
      return error instanceof DbError ? error.code : 'other'
    }
    return 'accepted'
  }
  const labelAll = () => {
    save(aa, [[samePack, 'exact'], [otherPack, 'equivalent'], [otherBrand, 'hard_negative']])
    save(aaa, [])
    save(coin, [[theirCoin, 'exact']])
  }

  it('draws the sample once, holding every other product back, and changes nothing when asked again', () => {
    expect(loadGoldenPage(db())).toMatchObject({ drawable: 3, sources: [], current: null })
    expect(draw()).toEqual({ drawn: 3, total: 3 })
    const drawn = db().select().from(goldenSources).orderBy(goldenSources.id).all()
    expect(drawn.map((row) => row.productId).sort()).toEqual([aa.id, aaa.id, coin.id].sort())
    expect(drawn.map((row) => row.isHoldout)).toEqual([false, true, false])
    expect(draw(1)).toEqual({ drawn: 0, total: 3 })
    expect(db().select().from(goldenSources).orderBy(goldenSources.id).all()).toEqual(drawn)
  })

  it('draws only products that are on sale, in scope and fully read, and says so when there is none', () => {
    bench.setProduct(aaa, { status: 'delisted' })
    bench.setProduct(coin, { inScope: false })
    expect(draw()).toEqual({ drawn: 1, total: 1 })
    harness.database.sqlite.prepare('delete from golden_sources').run()
    bench.setProduct(aa, { attributesComplete: false })
    expect(() => draw()).toThrow('There is no product of ours to draw yet')
  })

  it('shows each product every competitor product of its brand or size, closest first, whatever the rules would pair', () => {
    draw()
    const page = loadGoldenPage(db(), aa.id)
    expect(page.current).toMatchObject({ productId: aa.id, brand: 'energizer', size: 'AA', packCount: 8, isLabelled: false })
    // The one with our model number comes first.
    expect(page.current?.candidates.map((row) => [row.productId, row.hasSameIdentifier, row.isSameBrand, row.isSameSize, row.choice, row.isNew])).toEqual([
      [samePack.id, true, true, true, 'neither', false],
      [otherPack.id, false, true, true, 'neither', false],
      [otherBrand.id, false, false, true, 'neither', false],
    ])
    // Each product carries its model number as the retailer gives it: two lines of one brand can share a size and a title.
    expect(page.current?.model).toBe('E91BP8')
    expect(page.current?.candidates.map((row) => row.model)).toEqual(['E91BP8', null, null])
    // Another size of the same brand is shown; a product of neither the brand nor the size is not.
    expect(loadGoldenPage(db(), aaa.id).current?.candidates.map((row) => row.productId).sort()).toEqual([samePack.id, otherPack.id].sort())
    expect(loadGoldenPage(db(), coin.id).current?.candidates.map((row) => [row.productId, row.isSameSize])).toEqual([[theirCoin.id, true], [otherBrand.id, false]])
    expect(JSON.stringify(page)).not.toContain(unrelated.title)
  })

  it('shows a product that carries our barcode or model number even when its brand and size read differently', () => {
    draw()
    bench.setProduct(unrelated, { upc: '00039800011329' })
    bench.setProduct(aa, { upc: '00039800011329' })
    // It is listed with the other identifier match, ahead of everything shown for its brand or size.
    expect(loadGoldenPage(db(), aa.id).current?.candidates.slice(0, 2)).toMatchObject([{ productId: samePack.id, hasSameIdentifier: true }, { productId: unrelated.id, hasSameIdentifier: true, isSameBrand: false, isSameSize: false }])
    bench.setProduct(unrelated, { upc: null, modelNorm: 'CR2032X' })
    bench.setProduct(coin, { modelNorm: 'CR2032X' })
    expect(loadGoldenPage(db(), coin.id).current?.candidates.map((row) => row.productId)).toContain(unrelated.id)
    expect(loadGoldenPage(db(), aa.id).current?.candidates.map((row) => row.productId)).not.toContain(unrelated.id)
  })

  it('stores what a person chose, counts progress, and moves on to the next product not yet labelled', () => {
    draw()
    const firstOpen = loadGoldenPage(db()).current?.productId
    expect(loadGoldenPage(db(), 999_999).current?.productId).toBe(firstOpen)
    save(aa, [[samePack, 'exact'], [otherPack, 'equivalent'], [otherBrand, 'hard_negative']])
    expect(db().select().from(goldenLabels).orderBy(goldenLabels.targetProductId).all().map((row) => [row.targetProductId, row.label, row.isHardNegative])).toEqual([
      [samePack.id, 'exact', false],
      [otherPack.id, 'equivalent', false],
      [otherBrand.id, 'neither', true],
    ])
    // A candidate left at "neither" is stored too: the set is what was on the page.
    save(aaa, [])
    expect(db().select().from(goldenLabels).all().filter((row) => row.sourceProductId === aaa.id).map((row) => [row.label, row.isHardNegative])).toEqual([['neither', false], ['neither', false]])
    harness.database.sqlite.prepare('delete from golden_labels where source_product_id = ?').run(aaa.id)
    harness.database.sqlite.prepare('update golden_sources set labelled_at = null where product_id = ?').run(aaa.id)
    const page = loadGoldenPage(db())
    expect(page).toMatchObject({ labelled: 1, hardNegatives: 1 })
    expect(page.current?.productId).not.toBe(aa.id)
    expect(loadGoldenPage(db(), aa.id).current).toMatchObject({ isLabelled: true, candidates: [{ choice: 'exact' }, { choice: 'equivalent' }, { choice: 'hard_negative' }] })

    // Saving again replaces the labels; saving none records that nothing matches.
    harness.advance()
    save(aa, [[samePack, 'exact']])
    expect(db().select().from(goldenLabels).all().map((row) => row.label).sort()).toEqual(['exact', 'neither', 'neither'])
    save(aaa, [])
    save(coin, [])
    expect(loadGoldenPage(db())).toMatchObject({ labelled: 3, hardNegatives: 0, current: null })
  })

  it('refuses answers for a product outside the sample, and answers that do not cover exactly the candidates there are', () => {
    draw()
    const all: Chosen = [[samePack, 'exact'], [otherPack, 'neither'], [otherBrand, 'neither']]
    expect(refused(() => post(samePack, []))).toBe('not_found')
    // A product that was not shown, one missing, and one answered twice.
    expect(refused(() => post(aa, [...all, [unrelated, 'exact']]))).toBe('out_of_date')
    expect(refused(() => post(aa, [[samePack, 'exact'], [otherPack, 'neither'], [coin, 'neither']]))).toBe('out_of_date')
    expect(refused(() => post(aa, all.slice(0, 2)))).toBe('out_of_date')
    expect(refused(() => post(aa, [...all, [samePack, 'equivalent']]))).toBe('invalid_input')
    expect(db().select().from(goldenLabels).all()).toEqual([])
    expect(loadGoldenPage(db()).labelled).toBe(0)
    expect(refused(() => post(aa, all))).toBe('accepted')
    for (const bad of [{ sourceProductId: '0' }, { sourceProductId: '1 or 1=1' }, { labels: [{ targetProductId: 1, choice: 'maybe' }] }, { labels: [{ targetProductId: 'x', choice: 'exact' }] }]) {
      expect(goldenLabelsSchema.safeParse({ sourceProductId: 1, labels: [], ...bad }).success).toBe(false)
    }
    expect(goldenLabelsSchema.parse({ sourceProductId: '12', labels: [{ targetProductId: '7', choice: 'hard_negative' }, { targetProductId: '8', choice: 'neither' }] })).toEqual({
      sourceProductId: 12,
      labels: [{ targetProductId: 7, choice: 'hard_negative' }, { targetProductId: 8, choice: 'neither' }],
    })
  })

  it('keeps the labelled set to what a person was shown, whatever the catalogue does afterwards', async () => {
    draw()
    labelAll()
    const before = buildGoldenFile(db())

    // A new competitor product appears, and it would be accepted as the same item as ours.
    const stale = loadGoldenPage(db(), aa.id).current?.candidates ?? []
    const newcomer = bench.theirs({ title: 'Energizer MAX AA Alkaline Batteries (8-Pack) New Look' })
    await bench.normalize()
    const page = loadGoldenPage(db(), aa.id)
    expect(page.current?.candidates.find((row) => row.productId === newcomer.id)).toMatchObject({ choice: 'neither', isNew: true })
    expect(page.current?.candidates.filter((row) => row.isNew)).toHaveLength(1)
    // Nobody has looked at it, so it is no part of the set: it is neither a "neither" nor a false "same item".
    const after = buildGoldenFile(db())
    expect(after.sources).toEqual(before.sources)
    expect(after.products.map((product) => product.id)).not.toContain(newcomer.id)
    const score = scoreGoldenFile(after, SETTINGS, MIN)
    expect([...score.tuning.falseExact, ...score.holdout.falseExact]).toEqual([])
    // A form loaded before it appeared is refused, so it cannot be recorded unseen.
    expect(refused(() => saveGoldenLabels(db(), { sourceProductId: aa.id, labels: stale.map((row) => ({ targetProductId: row.productId, choice: row.choice })) }, harness.now()))).toBe('out_of_date')
    save(aa, [[samePack, 'exact'], [otherPack, 'equivalent'], [otherBrand, 'hard_negative'], [newcomer, 'exact']])
    expect(buildGoldenFile(db()).sources.find((source) => source.product_id === aa.id)?.candidates).toContainEqual({ product_id: newcomer.id, label: 'exact', is_hard_negative: false })

    // A labelled product that later reads as another brand and size stays in the set with its label.
    bench.setProduct(samePack, { brandNorm: 'rayovac', modelNorm: null, attributes: unrelated.attributes === null ? null : (createProductRepository(db()).findById(unrelated.id)?.attributes ?? null) })
    expect(loadGoldenPage(db(), aa.id).current?.candidates.map((row) => row.productId)).not.toContain(samePack.id)
    expect(buildGoldenFile(db()).sources.find((source) => source.product_id === aa.id)?.candidates).toContainEqual({ product_id: samePack.id, label: 'exact', is_hard_negative: false })
  })

  it('scores each product in its own half only', () => {
    draw()
    labelAll()
    const file = buildGoldenFile(db())
    const score = scoreGoldenFile(file, SETTINGS, MIN)
    const heldBack = file.sources.filter((source) => source.is_holdout)
    const pairsOf = (sources: typeof file.sources) => sources.reduce((sum, source) => sum + source.candidates.length, 0)
    expect(score.holdout).toMatchObject({ sources: 1, labelledPairs: pairsOf(heldBack) })
    expect(score.tuning).toMatchObject({ sources: 2, labelledPairs: pairsOf(file.sources) - pairsOf(heldBack) })
    // The Energizer AA product carries one "same item" and one "another pack size": both land in its half and nowhere else.
    const [withAa, without] = heldBack[0].product_id === aa.id ? [score.holdout, score.tuning] : [score.tuning, score.holdout]
    expect(withAa.equivalent).toMatchObject({ predicted: 1, correct: 1, expected: 1 })
    expect(without.equivalent).toMatchObject({ predicted: 0, correct: 0, expected: 0 })
    // The holdout is printed only when asked for.
    expect(describeScore('Rules alone', score, false).join('\n')).toContain('holdout half: 1 products, not shown')
    expect(describeScore('Rules alone', score, true).join('\n')).toContain('holdout half: 1 products, ')
    expect(describeScore('Rules alone', score, false).join('\n')).not.toContain('holdout half: 1 products, 2')
  })

  it('writes the labelled products as a file the rules can be scored from alone', () => {
    draw()
    expect(buildGoldenFile(db())).toMatchObject({ sources: [], products: [] })
    labelAll()
    const file = buildGoldenFile(db())
    expect(goldenFileSchema.parse(JSON.parse(JSON.stringify(file)))).toEqual(file)
    expect(file.simulated).toBe(aa.isSimulated)
    expect(file.products.map((product) => product.id)).toEqual([aa, aaa, coin, samePack, otherPack, otherBrand, theirCoin].map((product) => product.id).sort((left, right) => left - right))
    expect(file.products.find((product) => product.id === samePack.id)).toMatchObject({ key: `homedepot:${samePack.externalId}`, brand: 'energizer', model: 'E91BP8', attributes: { size: 'AA', packCount: 8 } })
    expect(file.sources.find((source) => source.product_id === aa.id)?.candidates).toEqual([
      { product_id: samePack.id, label: 'exact', is_hard_negative: false },
      { product_id: otherPack.id, label: 'equivalent', is_hard_negative: false },
      { product_id: otherBrand.id, label: 'neither', is_hard_negative: true },
    ])
    expect(file.sources.filter((source) => source.is_holdout)).toHaveLength(1)

    const score = scoreGoldenFile(file, SETTINGS, MIN)
    expect(score.hardNegatives).toBe(1)
    // The rules find the pair with the same model number and the other pack; the coin cell needs the adjudicator.
    expect(whole(score, 'exact')).toEqual({ predicted: 1, correct: 1, expected: 2 })
    expect(whole(score, 'equivalent')).toEqual({ predicted: 1, correct: 1, expected: 1 })
    expect([...score.tuning.falseExact, ...score.holdout.falseExact]).toEqual([])
  })

  it('scores the rules alone and with the answers the adjudicator has, and names a pair accepted against its label', async () => {
    draw()
    labelAll()
    const verdict: Verdict = { relationship: 'exact', confidence: 0.95, source_size: 'CR2032', target_size: 'CR2032', source_pack_count: 4, target_pack_count: 4, differences: [], rationale: 'Same coin cell.' }
    const asked: number[][] = []
    const onFile: Adjudicator = async (pairs) => {
      asked.push(...pairs.map((pair) => [pair.source.id, pair.target.id]))
      return pairs.map(() => ({ adjudication: { kind: 'verdict', verdict }, llmCallId: null }))
    }
    const deps = { db: db(), settings: SETTINGS, minAutoConfidence: MIN, now: harness.now }
    const report = await evaluateGoldenSet({ ...deps, adjudicator: onFile })
    expect(asked).toEqual([[coin.id, theirCoin.id]])
    expect(report).toMatchObject({ unsettled: 1, answered: 1 })
    expect(whole(report.rulesOnly, 'exact')).toEqual({ predicted: 1, correct: 1, expected: 2 })
    expect(whole(report.withAdjudicator, 'exact')).toEqual({ predicted: 2, correct: 2, expected: 2 })
    expect(await evaluateGoldenSet({ ...deps, adjudicator: null })).toMatchObject({ unsettled: 1, answered: 0 })
    const gaveUp: Adjudicator = async (pairs) => pairs.map(() => ({ adjudication: { kind: 'unavailable', reason: 'llm_unavailable' }, llmCallId: null }))
    expect(await evaluateGoldenSet({ ...deps, adjudicator: gaveUp })).toMatchObject({ unsettled: 1, answered: 0 })

    // A person says the same-model pair is another pack size: the rules' "same item" is then named as wrong.
    save(aa, [[samePack, 'equivalent']])
    const wrong = await evaluateGoldenSet({ ...deps, adjudicator: null })
    expect([...wrong.rulesOnly.tuning.falseExact, ...wrong.rulesOnly.holdout.falseExact]).toEqual([{ sourceId: aa.id, targetId: samePack.id, label: 'equivalent' }])
    const text = describeScore('Rules alone', wrong.rulesOnly, true).join('\n')
    expect(text).toContain(`accepted as the same item against the label: 1 [${aa.id}-${samePack.id} is equivalent]`)
    expect(text).toContain('exact: precision 0.0% (0 of 1 accepted)')
    expect(text).toContain('precision n/a (0 of 0 accepted)')
    expect(text.includes('SIMULATED')).toBe(wrong.rulesOnly.simulated)
  })
})
