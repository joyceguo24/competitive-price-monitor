/**
 * The golden set (design doc 7.6): drawing the products a person labels, and
 * scoring the matching against their labels. Both are pure: the same input
 * always gives the same sample and the same scores.
 */

export type GoldLabel = 'exact' | 'equivalent' | 'neither'

/**
 * What a person can say of a candidate while labelling. Saying nothing means
 * "neither"; `hard_negative` is a "neither" singled out as a near miss.
 */
export const GOLDEN_CHOICES = ['exact', 'equivalent', 'hard_negative'] as const
export type GoldenChoice = (typeof GOLDEN_CHOICES)[number]

/** Every answer a labelling form sends for a candidate that was shown, "neither" included. */
export const GOLDEN_ANSWERS = ['neither', ...GOLDEN_CHOICES] as const
export type GoldenAnswer = (typeof GOLDEN_ANSWERS)[number]

export type Sampled = Readonly<{ id: number; isHoldout: boolean }>

/** A small seeded generator (mulberry32), so a sample can be drawn again exactly. */
function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    const mixed = Math.imul(state ^ (state >>> 15), state | 1)
    const again = mixed ^ (mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61))
    return ((again ^ (again >>> 14)) >>> 0) / 4_294_967_296
  }
}

function shuffled<T>(items: readonly T[], random: () => number): readonly T[] {
  return items
    .map((item) => ({ item, order: random() }))
    .sort((left, right) => left.order - right.order)
    .map(({ item }) => item)
}

/**
 * Draws up to `count` products at random, spread over the sizes: one of every
 * size is taken before any size gives a second. Every other product drawn is
 * held out, so the holdout covers the sizes too.
 */
export function drawSample(products: readonly Readonly<{ id: number; size: string }>[], count: number, seed: number): readonly Sampled[] {
  const random = randomFrom(seed)
  const sizes = [...new Set(products.map((product) => product.size))].sort()
  const bySize = sizes.map((size) => shuffled(products.filter((product) => product.size === size).sort((left, right) => left.id - right.id), random))
  const rounds = Math.max(0, ...bySize.map((group) => group.length))
  const inTurn = Array.from({ length: rounds }, (_, round) => bySize.flatMap((group) => (group[round] === undefined ? [] : [group[round]]))).flat()
  return inTurn.slice(0, Math.max(0, count)).map((product, index) => ({ id: product.id, isHoldout: index % 2 === 1 }))
}

/** One labelled product of ours: every candidate it was shown, and what the person said of those that are something. */
export type GoldSource = Readonly<{ sourceId: number; candidateIds: readonly number[]; labels: ReadonlyMap<number, GoldLabel> }>

/** A pair the matching accepted without a person, and as what. */
export type Prediction = Readonly<{ sourceId: number; targetId: number; matchType: string }>

export type TypeScore = Readonly<{
  /** Pairs the matching accepted as this type, among pairs a person labelled. */
  predicted: number
  /** Of those, the ones the person labelled the same. */
  correct: number
  /** Pairs the person labelled as this type. */
  expected: number
  /** `correct / predicted`, or null with nothing predicted. */
  precision: number | null
  /** `correct / expected`, or null with nothing expected. */
  recall: number | null
}>

export type Evaluation = Readonly<{
  sources: number
  labelledPairs: number
  exact: TypeScore
  equivalent: TypeScore
  /** Pairs accepted as the same item that a person says are not. The gate is that there are none. */
  falseExact: readonly Readonly<{ sourceId: number; targetId: number; label: GoldLabel }>[]
}>

const pairKey = (sourceId: number, targetId: number): string => `${sourceId}:${targetId}`
const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole)

/**
 * Scores accepted pairs against the labels. Only pairs a person was shown are
 * judged: a candidate of a labelled product (unlabelled means "neither"), or
 * a hard negative. A pair outside those says nothing either way.
 */
export function evaluate(gold: readonly GoldSource[], hardNegatives: readonly Readonly<{ sourceId: number; targetId: number }>[], predictions: readonly Prediction[]): Evaluation {
  const labelled = new Map<string, GoldLabel>([
    ...hardNegatives.map((pair) => [pairKey(pair.sourceId, pair.targetId), 'neither'] as const),
    ...gold.flatMap((source) => source.candidateIds.map((targetId) => [pairKey(source.sourceId, targetId), source.labels.get(targetId) ?? 'neither'] as const)),
  ])
  const judged = predictions.flatMap((prediction) => {
    const label = labelled.get(pairKey(prediction.sourceId, prediction.targetId))
    return label === undefined ? [] : [{ ...prediction, label }]
  })
  const score = (type: 'exact' | 'equivalent'): TypeScore => {
    const predicted = judged.filter((pair) => pair.matchType === type)
    const correct = predicted.filter((pair) => pair.label === type).length
    const expected = [...labelled.values()].filter((label) => label === type).length
    return { predicted: predicted.length, correct, expected, precision: ratio(correct, predicted.length), recall: ratio(correct, expected) }
  }
  return {
    sources: gold.length,
    labelledPairs: labelled.size,
    exact: score('exact'),
    equivalent: score('equivalent'),
    falseExact: judged.filter((pair) => pair.matchType === 'exact' && pair.label !== 'exact').map(({ sourceId, targetId, label }) => ({ sourceId, targetId, label })),
  }
}

/** A person's audit of pairs that were accepted without one: how many they looked at, and how many they agreed with. */
export type AuditScore = Readonly<{ audited: number; agreed: number; precision: number | null }>

/** `acceptedAs` is what the matching said; `decidedAs` is the type the person approved, or null when they rejected the pair. */
export function scoreAudit(decisions: readonly Readonly<{ acceptedAs: string; decidedAs: string | null }>[], type: 'exact' | 'equivalent'): AuditScore {
  const audited = decisions.filter((decision) => decision.acceptedAs === type)
  const agreed = audited.filter((decision) => decision.decidedAs === type).length
  return { audited: audited.length, agreed, precision: ratio(agreed, audited.length) }
}
