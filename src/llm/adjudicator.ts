import { createHash } from 'node:crypto'
import { z } from 'zod'
import { ADJUDICATION_PROMPT_VERSION, ADJUDICATION_SYSTEM_PROMPT, adjudicationUserMessage, buildAdjudicationInput, canonicalInput, type InputLimits } from '@/core/match/adjudication-input'
import type { UnavailableReason } from '@/core/match/outcome'
import { verdictSchema } from '@/core/match/verdict'
import type { Db } from '@/db/connection'
import { createLlmCallRepository, type LlmCall, type LlmCallKey, type LlmCallStatus } from '@/db/repositories/llm-calls'
import { describeError, type Logger } from '@/lib/logger'
import { mapWithLimit } from '@/lib/pool'
import type { AdjudicatedPair, AdjudicateOptions, Adjudicator, PairToAdjudicate } from '@/pipeline/stages/adjudication'
import type { LlmClient, LlmRequest, LlmResponse } from './client'
import { toProductText } from './product-text'

/**
 * Answers the pairs the rules could not settle (design doc 8).
 *
 * For each pair, in this order: an answer already on file for the same
 * question is used, whether or not a model is available now; with no client
 * the pair is left for a person; a pair past the run's time, call or cost
 * limit is left for a person; otherwise the model is asked once and the call
 * is stored with what it cost. A pair that got no answer comes back with the
 * reason. Only a ledger that cannot be read or written fails the job.
 *
 * The limits count three things together: calls on file for the run, calls
 * in flight (held at the most they can cost), and calls that failed outright
 * (which leave no row, and are assumed to have cost the most they could).
 */

export type AdjudicatorDeps = Readonly<{
  db: Db
  /** Null when no API key is configured. Answers on file are still used. */
  client: LlmClient | null
  model: string
  effort: LlmRequest['effort']
  maxTokens: number
  /** The most one run may spend, in millionths of a dollar. */
  capMicrousd: number
  maxCalls: number
  /** After this many calls of a run have failed outright, no more are made for it. */
  maxFailures: number
  concurrency: number
  softLimitMs: number
  /** Price per million tokens, in millionths of a dollar. */
  price: Readonly<{ input: number; output: number }>
  limits: InputLimits
  now: () => number
  log: Logger
}>

const PURPOSE = 'match_adjudication'
const TOKENS_PER_MILLION = 1_000_000
/** A cautious guess at tokens from characters, for reserving budget before a call: real text runs to three or four characters a token. */
const CHARS_PER_TOKEN = 2
const MAX_STORED_RESPONSE = 4_000
const FINGERPRINT_LENGTH = 12

const REASON_BY_STATUS: Readonly<Record<Exclude<LlmCallStatus, 'succeeded'>, UnavailableReason>> = {
  refused: 'llm_refused',
  truncated: 'llm_truncated',
  invalid: 'llm_invalid_answer',
}

const unavailable = (reason: UnavailableReason): AdjudicatedPair => ({ adjudication: { kind: 'unavailable', reason }, llmCallId: null, costMicrousd: 0 })

export const costMicrousd = (price: AdjudicatorDeps['price'], inputTokens: number, outputTokens: number): number =>
  Math.ceil((inputTokens * price.input + outputTokens * price.output) / TOKENS_PER_MILLION)

/** The answer a stored call gives. `paid` is what this run paid for it: nothing when it was found on file. */
function fromStored(call: LlmCall, paid: number): AdjudicatedPair {
  if (call.status !== 'succeeded') return { adjudication: { kind: 'unavailable', reason: REASON_BY_STATUS[call.status] }, llmCallId: call.id, costMicrousd: paid }
  try {
    const verdict = verdictSchema.parse(JSON.parse(call.response ?? ''))
    return { adjudication: { kind: 'verdict', verdict }, llmCallId: call.id, costMicrousd: paid }
  } catch {
    return { adjudication: { kind: 'unavailable', reason: 'llm_invalid_answer' }, llmCallId: call.id, costMicrousd: paid }
  }
}

/** Why the model stopped is read first: a refusal or a cut-off answer carries nothing to parse. */
function statusOf(response: LlmResponse): LlmCallStatus {
  if (response.stopReason === 'refusal') return 'refused'
  if (response.stopReason === 'max_tokens') return 'truncated'
  return verdictSchema.safeParse(response.parsed).success ? 'succeeded' : 'invalid'
}

const storedResponse = (response: LlmResponse): string | null => {
  const verdict = verdictSchema.safeParse(response.parsed)
  if (verdict.success) return JSON.stringify(verdict.data)
  return response.parsed === null || response.parsed === undefined ? null : JSON.stringify(response.parsed).slice(0, MAX_STORED_RESPONSE)
}

type Question = Readonly<{ key: LlmCallKey; request: string; llmRequest: LlmRequest; worstCaseMicrousd: number }>

/**
 * The stored "prompt version": the version number, and a fingerprint of
 * everything else that makes the question what it is (the instructions, the
 * answer's shape, how hard and how long the model may think). An answer on
 * file is reused only for the very same question, even if someone changes the
 * instructions and forgets to raise the number.
 */
export function promptVersionOf(deps: Pick<AdjudicatorDeps, 'effort' | 'maxTokens'>): string {
  const fixedParts = JSON.stringify([ADJUDICATION_SYSTEM_PROMPT, z.toJSONSchema(verdictSchema), deps.effort, deps.maxTokens])
  return `${ADJUDICATION_PROMPT_VERSION}.${createHash('sha256').update(fixedParts, 'utf8').digest('hex').slice(0, FINGERPRINT_LENGTH)}`
}

function questionFor(deps: AdjudicatorDeps, promptVersion: string, pair: PairToAdjudicate): Question {
  const input = buildAdjudicationInput(pair.proposal.rule, toProductText(pair.source), toProductText(pair.target), deps.limits)
  const request = canonicalInput(input)
  const user = adjudicationUserMessage(input)
  return {
    key: { model: deps.model, promptVersion, inputHash: createHash('sha256').update(request, 'utf8').digest('hex') },
    request,
    llmRequest: { model: deps.model, system: ADJUDICATION_SYSTEM_PROMPT, user, effort: deps.effort, maxTokens: deps.maxTokens, schema: verdictSchema },
    // The most the call can cost: every output token used, and the prompt counted at a cautious rate.
    worstCaseMicrousd: costMicrousd(deps.price, Math.ceil((ADJUDICATION_SYSTEM_PROMPT.length + user.length) / CHARS_PER_TOKEN), deps.maxTokens),
  }
}

/** Calls of a run that failed outright: how many, and the most they can have cost. Their real cost is not known, so the worst is assumed. */
type Unrecorded = Readonly<{ calls: number; costMicrousd: number }>
const NONE_UNRECORDED: Unrecorded = { calls: 0, costMicrousd: 0 }

/** Token counts as whole numbers, or null when the client reported something that is not a count. */
const tokensOf = (response: LlmResponse): Readonly<{ input: number; output: number }> | null => {
  const isCount = (value: number): boolean => Number.isFinite(value) && value >= 0
  return isCount(response.inputTokens) && isCount(response.outputTokens) ? { input: Math.ceil(response.inputTokens), output: Math.ceil(response.outputTokens) } : null
}

export function createAdjudicator(deps: AdjudicatorDeps): Adjudicator {
  const calls = createLlmCallRepository(deps.db)
  const promptVersion = promptVersionOf(deps)
  // Kept for as long as the worker lives, by run: a failed call leaves no row, and must still count against the run's limits.
  const unrecorded = new Map<number, Unrecorded>()

  return async (pairs, options) => {
    // Calls started and not yet ended: how many, and the room kept for them. Their cost is not in the ledger yet.
    let inFlight = 0
    let reservedMicrousd = 0
    // One call per question: a second pair with the same text waits for the first one's answer.
    const asking = new Map<string, Promise<AdjudicatedPair>>()
    const failedSoFar = (): Unrecorded => unrecorded.get(options.runId) ?? NONE_UNRECORDED
    const noteFailure = (question: Question, error: string): AdjudicatedPair => {
      const before = failedSoFar()
      unrecorded.set(options.runId, { calls: before.calls + 1, costMicrousd: before.costMicrousd + question.worstCaseMicrousd })
      deps.log.warn('adjudicator_call_failed', { model: deps.model, error })
      return unavailable('llm_error')
    }

    /** Why no further call may start, or null when one may. */
    const limitReached = (question: Question): UnavailableReason | null => {
      if (deps.now() - options.startedAt >= deps.softLimitMs) return 'llm_out_of_time'
      const failed = failedSoFar()
      if (failed.calls >= deps.maxFailures) return 'llm_error'
      const stored = calls.spentByRun(options.runId)
      if (stored.calls + failed.calls + inFlight >= deps.maxCalls) return 'budget_exhausted'
      const committed = stored.costMicrousd + failed.costMicrousd + reservedMicrousd
      return committed + question.worstCaseMicrousd > deps.capMicrousd ? 'budget_exhausted' : null
    }

    const call = async (client: LlmClient, question: Question): Promise<LlmResponse | null> => {
      try {
        return await client(question.llmRequest, options.signal)
      } catch (error) {
        // A call that failed outright is not stored, so a later run asks again. The message is logged with credentials removed.
        noteFailure(question, describeError(error))
        return null
      }
    }

    const store = (question: Question, response: LlmResponse, askedAt: number): AdjudicatedPair => {
      const tokens = tokensOf(response)
      if (tokens === null) return noteFailure(question, 'The client reported token counts that are not numbers')
      const cost = costMicrousd(deps.price, tokens.input, tokens.output)
      // No catch around this: if the ledger cannot be written the job fails loudly, rather than going on spending unrecorded.
      const record = { purpose: PURPOSE, ...question.key, request: question.request, response: storedResponse(response), stopReason: response.stopReason, inputTokens: tokens.input, outputTokens: tokens.output, costMicrousd: cost, latencyMs: Math.max(0, deps.now() - askedAt), status: statusOf(response), pipelineRunId: options.runId }
      return fromStored(calls.record(record, deps.now()), cost)
    }

    const ask = async (client: LlmClient, question: Question): Promise<AdjudicatedPair> => {
      const askedAt = deps.now()
      inFlight += 1
      reservedMicrousd += question.worstCaseMicrousd
      try {
        const response = await call(client, question)
        return response === null ? unavailable('llm_error') : store(question, response, askedAt)
      } finally {
        // Released only once the call is in the ledger or counted as failed: there is no moment at which its cost is counted nowhere.
        inFlight -= 1
        reservedMicrousd -= question.worstCaseMicrousd
      }
    }

    const answer = (pair: PairToAdjudicate): Promise<AdjudicatedPair> => {
      const question = questionFor(deps, promptVersion, pair)
      const onFile = calls.find(question.key)
      if (onFile !== null) return Promise.resolve(fromStored(onFile, 0))
      if (deps.client === null) return Promise.resolve(unavailable('llm_unavailable'))
      if (options.signal.aborted) return Promise.resolve(unavailable('llm_error'))
      const sameQuestion = asking.get(question.key.inputHash)
      // The first pair to ask pays; this one shares the answer.
      if (sameQuestion !== undefined) return sameQuestion.then((shared) => ({ ...shared, costMicrousd: 0 }))
      const reason = limitReached(question)
      if (reason !== null) return Promise.resolve(unavailable(reason))
      const asked = ask(deps.client, question)
      asking.set(question.key.inputHash, asked)
      return asked
    }

    let done = 0
    const answers = await mapWithLimit(pairs, deps.concurrency, async (pair) => {
      const result = await answer(pair)
      done += 1
      options.onProgress(done, pairs.length)
      return result
    })
    logSummary(deps, options, answers)
    return answers
  }
}

function logSummary(deps: AdjudicatorDeps, options: AdjudicateOptions, answers: readonly AdjudicatedPair[]): void {
  const reasons = answers.flatMap(({ adjudication }) => (adjudication.kind === 'unavailable' ? [adjudication.reason] : []))
  deps.log.info('adjudication_done', {
    run: options.runId,
    model: deps.model,
    pairs: answers.length,
    verdicts: answers.length - reasons.length,
    cost_microusd: answers.reduce((sum, answer) => sum + (answer.costMicrousd ?? 0), 0),
    ...Object.fromEntries([...new Set(reasons)].sort().map((reason) => [reason, reasons.filter((other) => other === reason).length])),
  })
}
