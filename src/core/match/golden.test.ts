import { describe, expect, it } from 'vitest'
import { drawSample, evaluate, scoreAudit, type GoldSource } from './golden'

const products = (sizes: Readonly<Record<string, number>>) =>
  Object.entries(sizes).flatMap(([size, count], group) => Array.from({ length: count }, (_, index) => ({ id: group * 100 + index + 1, size })))

describe('drawSample', () => {
  const catalog = products({ AA: 30, AAA: 20, '9V': 3, CR2032: 1 })

  it('draws the same sample for the same seed, and another for another seed', () => {
    expect(drawSample(catalog, 10, 7)).toEqual(drawSample(catalog, 10, 7))
    expect(drawSample([...catalog].reverse(), 10, 7)).toEqual(drawSample(catalog, 10, 7))
    expect(drawSample(catalog, 10, 8)).not.toEqual(drawSample(catalog, 10, 7))
  })

  it('takes one of every size before any size gives a second, and never the same product twice', () => {
    const sizeOf = new Map(catalog.map((product) => [product.id, product.size]))
    const sample = drawSample(catalog, 12, 1)
    expect(sample).toHaveLength(12)
    expect(new Set(sample.map((drawn) => drawn.id)).size).toBe(12)
    expect(sample.slice(0, 4).map((drawn) => sizeOf.get(drawn.id)).sort()).toEqual(['9V', 'AA', 'AAA', 'CR2032'])
    const counts = (size: string) => sample.filter((drawn) => sizeOf.get(drawn.id) === size).length
    expect([counts('CR2032'), counts('9V'), counts('AAA'), counts('AA')]).toEqual([1, 3, 4, 4])
  })

  it('holds out every other product drawn', () => {
    const sample = drawSample(catalog, 40, 3)
    expect(sample.filter((drawn) => drawn.isHoldout)).toHaveLength(20)
    expect(sample.map((drawn) => drawn.isHoldout).slice(0, 4)).toEqual([false, true, false, true])
  })

  it('draws everything there is when asked for more, and nothing when asked for none', () => {
    expect(drawSample(products({ AA: 2, C: 1 }), 40, 1)).toHaveLength(3)
    expect(drawSample(catalog, 0, 1)).toEqual([])
    expect(drawSample(catalog, -5, 1)).toEqual([])
    expect(drawSample([], 40, 1)).toEqual([])
  })
})

describe('evaluate', () => {
  const gold: readonly GoldSource[] = [
    { sourceId: 1, candidateIds: [10, 11, 12, 13], labels: new Map([[10, 'exact'], [11, 'equivalent'], [12, 'equivalent']]) },
    { sourceId: 2, candidateIds: [10, 14], labels: new Map([[14, 'exact']]) },
  ]

  it('scores accepted pairs against the labels, an unlabelled candidate counting as neither', () => {
    const result = evaluate(gold, [], [
      { sourceId: 1, targetId: 10, matchType: 'exact' },
      { sourceId: 1, targetId: 11, matchType: 'equivalent' },
      { sourceId: 1, targetId: 13, matchType: 'equivalent' },
      { sourceId: 2, targetId: 10, matchType: 'comparable' },
    ])
    expect(result).toEqual({
      sources: 2,
      labelledPairs: 6,
      exact: { predicted: 1, correct: 1, expected: 2, precision: 1, recall: 0.5 },
      equivalent: { predicted: 2, correct: 1, expected: 2, precision: 0.5, recall: 0.5 },
      falseExact: [],
    })
  })

  it('names every pair accepted as the same item that a person says is not, hard negatives included', () => {
    const result = evaluate(gold, [{ sourceId: 3, targetId: 20 }], [
      { sourceId: 1, targetId: 11, matchType: 'exact' },
      { sourceId: 2, targetId: 10, matchType: 'exact' },
      { sourceId: 3, targetId: 20, matchType: 'exact' },
      { sourceId: 2, targetId: 14, matchType: 'exact' },
    ])
    expect(result.falseExact).toEqual([
      { sourceId: 1, targetId: 11, label: 'equivalent' },
      { sourceId: 2, targetId: 10, label: 'neither' },
      { sourceId: 3, targetId: 20, label: 'neither' },
    ])
    expect(result.exact).toMatchObject({ predicted: 4, correct: 1, precision: 0.25 })
    expect(result.labelledPairs).toBe(7)
  })

  it('does not judge a pair no person was shown, and gives no ratio where there is nothing to divide by', () => {
    const result = evaluate(gold, [], [{ sourceId: 1, targetId: 99, matchType: 'exact' }, { sourceId: 9, targetId: 10, matchType: 'exact' }])
    expect(result.exact).toEqual({ predicted: 0, correct: 0, expected: 2, precision: null, recall: 0 })
    expect(evaluate([], [], [])).toMatchObject({ sources: 0, labelledPairs: 0, exact: { precision: null, recall: null }, equivalent: { precision: null, recall: null } })
  })
})

describe('scoreAudit', () => {
  it('counts a pair as right only when the person approved it as what the matching said', () => {
    const decisions = [
      { acceptedAs: 'exact', decidedAs: 'exact' },
      { acceptedAs: 'exact', decidedAs: 'equivalent' },
      { acceptedAs: 'exact', decidedAs: null },
      { acceptedAs: 'equivalent', decidedAs: 'equivalent' },
    ]
    expect(scoreAudit(decisions, 'exact')).toEqual({ audited: 3, agreed: 1, precision: 1 / 3 })
    expect(scoreAudit(decisions, 'equivalent')).toEqual({ audited: 1, agreed: 1, precision: 1 })
    expect(scoreAudit([], 'exact')).toEqual({ audited: 0, agreed: 0, precision: null })
  })
})
