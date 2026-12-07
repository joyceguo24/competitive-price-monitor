import { proposeForGoldenFile, scoreGoldenFile, type GoldenFile, type GoldenScore } from '@/core/match/golden-file'
import type { Adjudication } from '@/core/match/outcome'
import type { MatchSettings } from '@/core/match/types'
import { type Db, readTransaction } from '@/db/connection'
import { buildGoldenFile } from '@/db/queries/golden-page'
import { createProductRepository } from '@/db/repositories/products'
import type { Adjudicator } from './stages/adjudication'

/**
 * Scores the matching against the golden set held in the database (design
 * doc 7.6), twice: the rules alone, and the rules with the adjudicator's
 * answers. The adjudicator given here is expected to make no call: it returns
 * the answers already on file, so measuring costs nothing.
 */

export type GoldenEvaluationDeps = Readonly<{ db: Db; settings: MatchSettings; minAutoConfidence: number; adjudicator: Adjudicator | null; now: () => number }>

export type GoldenReport = Readonly<{
  file: GoldenFile
  rulesOnly: GoldenScore
  withAdjudicator: GoldenScore
  /** Pairs the rules could not settle, and how many of them have an answer on file. */
  unsettled: number
  answered: number
}>

const NOT_A_RUN = 0
const keyOf = (pair: Readonly<{ sourceId: number; targetId: number }>): string => `${pair.sourceId}:${pair.targetId}`

async function answersOnFile(deps: GoldenEvaluationDeps, file: GoldenFile): Promise<Readonly<{ unsettled: number; answers: ReadonlyMap<string, Adjudication> }>> {
  const products = createProductRepository(deps.db)
  const pairs = proposeForGoldenFile(file, deps.settings).flatMap((proposal) => {
    const [source, target] = [products.findById(proposal.sourceId), products.findById(proposal.targetId)]
    return proposal.needsAdjudication && source !== null && target !== null ? [{ proposal, source, target }] : []
  })
  if (deps.adjudicator === null || pairs.length === 0) return { unsettled: pairs.length, answers: new Map() }
  const answered = await deps.adjudicator(pairs, { runId: NOT_A_RUN, startedAt: deps.now(), signal: new AbortController().signal, onProgress: () => undefined })
  return { unsettled: pairs.length, answers: new Map(pairs.flatMap((pair, index) => (answered[index] === undefined ? [] : [[keyOf(pair.proposal), answered[index].adjudication] as const]))) }
}

export async function evaluateGoldenSet(deps: GoldenEvaluationDeps): Promise<GoldenReport> {
  const file = readTransaction(deps.db, buildGoldenFile)
  const { unsettled, answers } = await answersOnFile(deps, file)
  return {
    file,
    rulesOnly: scoreGoldenFile(file, deps.settings, deps.minAutoConfidence),
    withAdjudicator: scoreGoldenFile(file, deps.settings, deps.minAutoConfidence, (proposal) => answers.get(keyOf(proposal)) ?? null),
    unsettled,
    answered: [...answers.values()].filter((answer) => answer.kind === 'verdict').length,
  }
}
