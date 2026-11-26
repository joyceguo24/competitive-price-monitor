import type { Adjudication } from '@/core/match/outcome'
import type { Proposal } from '@/core/match/types'
import type { Product } from '@/db/repositories/products'

/**
 * The adjudicator as the match stage sees it (design doc 8): it is handed the
 * pairs the rules could not settle and answers each one, in order. It never
 * fails the stage: a pair it cannot answer comes back `unavailable` with the
 * reason, and goes to a person.
 */

export type PairToAdjudicate = Readonly<{ proposal: Proposal; source: Product; target: Product }>

/**
 * `llmCallId` is the stored call the answer came from, when one was made or
 * found on file. `costMicrousd` is what this run paid for it, in millionths
 * of a dollar: nothing for an answer found on file. Left out, it is nothing.
 */
export type AdjudicatedPair = Readonly<{ adjudication: Adjudication; llmCallId: number | null; costMicrousd?: number }>

export type AdjudicateOptions = Readonly<{
  runId: number
  /** When the job began. The adjudicator's time limit is counted from here, however many times the job calls it. */
  startedAt: number
  signal: AbortSignal
  onProgress: (done: number, total: number) => void
}>

export type Adjudicator = (pairs: readonly PairToAdjudicate[], options: AdjudicateOptions) => Promise<readonly AdjudicatedPair[]>
