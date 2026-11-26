import { z } from 'zod'
import { CHEMISTRIES, PERFORMANCE_TIERS, RECHARGEABLE_VALUES, SIZES } from '../normalize/types'
import { evaluate, type Evaluation, type GoldLabel, type GoldSource } from './golden'
import { resolveOutcome, type Adjudication } from './outcome'
import { proposeMatches } from './engine'
import type { MatchCandidate, MatchSettings, Proposal } from './types'

/**
 * The golden set as one file: every labelled product of ours, every candidate
 * it was shown, and what a person said of each pair. It carries the products
 * exactly as the matching rules read them, so the rules can be scored from
 * the file alone, with no database.
 */

const attributesSchema = z.strictObject({
  size: z.enum(SIZES),
  chemistry: z.enum(CHEMISTRIES),
  rechargeable: z.enum(RECHARGEABLE_VALUES),
  packCount: z.number().int().positive().nullable(),
  isPackAssumed: z.boolean(),
  productLine: z.string().min(1).nullable(),
  tier: z.enum(PERFORMANCE_TIERS),
  hasConflict: z.boolean(),
})

const productSchema = z.strictObject({
  id: z.number().int().positive(),
  /** The retailer and its own item number: what a person can look the product up by. */
  key: z.string().min(1),
  title: z.string(),
  brand: z.string().min(1).nullable(),
  model: z.string().min(1).nullable(),
  upc: z.string().min(1).nullable(),
  isActive: z.boolean(),
  isThirdParty: z.boolean(),
  inScope: z.boolean(),
  isComplete: z.boolean(),
  attributes: attributesSchema.nullable(),
})

export const goldenFileSchema = z.strictObject({
  schema_version: z.literal(1),
  /** True when our side holds made-up development products: scores then say how the rules behave, and nothing about real products. */
  simulated: z.boolean(),
  products: z.array(productSchema),
  sources: z.array(
    z.strictObject({
      product_id: z.number().int().positive(),
      is_holdout: z.boolean(),
      candidates: z.array(z.strictObject({ product_id: z.number().int().positive(), label: z.enum(['exact', 'equivalent', 'neither']), is_hard_negative: z.boolean() })),
    }),
  ),
})
export type GoldenFile = z.infer<typeof goldenFileSchema>
export type GoldenProduct = GoldenFile['products'][number]

export type GoldenScore = Readonly<{
  simulated: boolean
  hardNegatives: number
  /** The products the rules may be tuned against. */
  tuning: Evaluation
  /** The products held back: looked at only to check that tuning did not just fit the others. */
  holdout: Evaluation
}>

const toCandidate = (product: GoldenProduct): MatchCandidate => ({
  id: product.id,
  brand: product.brand,
  model: product.model,
  upc: product.upc,
  isActive: product.isActive,
  isThirdParty: product.isThirdParty,
  inScope: product.inScope,
  isComplete: product.isComplete,
  attributes: product.attributes,
})

/** The matching's proposals for the file's products: every labelled product of ours against every candidate in the file. */
export function proposeForGoldenFile(file: GoldenFile, settings: MatchSettings): readonly Proposal[] {
  const byId = new Map(file.products.map((product) => [product.id, product]))
  const pick = (ids: readonly number[]): readonly MatchCandidate[] => [...new Set(ids)].sort((left, right) => left - right).flatMap((id) => (byId.has(id) ? [toCandidate(byId.get(id) as GoldenProduct)] : []))
  const sources = pick(file.sources.map((source) => source.product_id))
  const targets = pick(file.sources.flatMap((source) => source.candidates.map((candidate) => candidate.product_id)))
  return proposeMatches(sources, targets, settings)
}

/**
 * Scores the matching against the file. A pair counts as predicted when it is
 * accepted without a person. `adjudicationFor` supplies the adjudicator's
 * answer for a pair the rules could not settle; left out, the rules are
 * scored alone and such a pair is predicted as nothing.
 */
export function scoreGoldenFile(file: GoldenFile, settings: MatchSettings, minAutoConfidence: number, adjudicationFor: (proposal: Proposal) => Adjudication | null = () => null): GoldenScore {
  const predictions = proposeForGoldenFile(file, settings).flatMap((proposal) => {
    const outcome = resolveOutcome(proposal, adjudicationFor(proposal), minAutoConfidence)
    return outcome.status === 'auto_accepted' ? [{ sourceId: proposal.sourceId, targetId: proposal.targetId, matchType: outcome.matchType }] : []
  })
  const goldOf = (isHoldout: boolean): readonly GoldSource[] =>
    file.sources
      .filter((source) => source.is_holdout === isHoldout)
      .map((source) => ({
        sourceId: source.product_id,
        candidateIds: source.candidates.map((candidate) => candidate.product_id),
        labels: new Map<number, GoldLabel>(source.candidates.map((candidate) => [candidate.product_id, candidate.label])),
      }))
  return {
    simulated: file.simulated,
    hardNegatives: file.sources.reduce((sum, source) => sum + source.candidates.filter((candidate) => candidate.is_hard_negative).length, 0),
    tuning: evaluate(goldOf(false), [], predictions),
    holdout: evaluate(goldOf(true), [], predictions),
  }
}

const percent = (value: number | null): string => (value === null ? 'n/a' : `${(value * 100).toFixed(1)}%`)

/**
 * A score as lines of text, for the evaluation command. The holdout half is
 * shown only when asked for: looking at it on every run would turn it into a
 * second tuning set.
 */
export function describeScore(label: string, score: GoldenScore, showHoldout: boolean): readonly string[] {
  const lines = (name: string, evaluation: Evaluation): readonly string[] => [
    `  ${name}: ${evaluation.sources} products, ${evaluation.labelledPairs} labelled pairs`,
    ...(['exact', 'equivalent'] as const).map((type) => {
      const of = evaluation[type]
      return `    ${type}: precision ${percent(of.precision)} (${of.correct} of ${of.predicted} accepted), recall ${percent(of.recall)} (${of.correct} of ${of.expected} labelled)`
    }),
    `    accepted as the same item against the label: ${evaluation.falseExact.length}${evaluation.falseExact.map((pair) => ` [${pair.sourceId}-${pair.targetId} is ${pair.label}]`).join('')}`,
  ]
  const holdout = showHoldout ? lines('holdout half', score.holdout) : [`  holdout half: ${score.holdout.sources} products, not shown. Add --holdout for the final check, after tuning is finished`]
  return [`${label}${score.simulated ? ' (our side is SIMULATED data: this shows how the rules behave, not how real products match)' : ''}`, ...lines('tuning half', score.tuning), ...holdout]
}
