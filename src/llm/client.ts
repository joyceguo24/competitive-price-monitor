import type { z } from 'zod'

/**
 * The one call the adjudicator makes to a language model, as an interface:
 * the adjudicator is written and tested against this, and the client that
 * talks to the Claude API implements it. A client throws when the call could
 * not be made or answered at all (network, credentials, rate limit).
 */

export type LlmRequest = Readonly<{
  model: string
  system: string
  user: string
  /** How much the model may think. The adjudicator's task is small: `low`. */
  effort: 'low' | 'medium' | 'high'
  maxTokens: number
  /** The shape the answer must have. The provider is asked to enforce it; the adjudicator checks again. */
  schema: z.ZodType
}>

export type LlmResponse = Readonly<{
  /** Why the model stopped, in the provider's words (`end_turn`, `refusal`, `max_tokens`, ...). Read before anything else. */
  stopReason: string | null
  /** The answer as the provider parsed it, or null when it gave none that parses. */
  parsed: unknown
  inputTokens: number
  outputTokens: number
}>

export type LlmClient = (request: LlmRequest, signal: AbortSignal) => Promise<LlmResponse>
