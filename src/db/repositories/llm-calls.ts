import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Executor } from '../connection'
import { DbError } from '../errors'
import { llmCalls } from '../schema'
import { LLM_CALL_STATUSES } from '../schema/enums'

/**
 * Stored adjudicator calls (design doc 8): the cache, the cost ledger and the
 * audit record in one table. A call is found again by its model, prompt
 * version and the hash of what was asked, so the same question is paid for
 * once and always gets the same answer.
 */

export type LlmCallStatus = (typeof LLM_CALL_STATUSES)[number]
export type LlmCall = Readonly<Omit<typeof llmCalls.$inferSelect, 'status'>> & Readonly<{ status: LlmCallStatus }>

export type LlmCallKey = Readonly<{ model: string; promptVersion: string; inputHash: string }>

const recordSchema = z.object({
  purpose: z.string().min(1),
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  inputHash: z.string().regex(/^[0-9a-f]{64}$/),
  request: z.string().min(1),
  response: z.string().nullable(),
  stopReason: z.string().nullable(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costMicrousd: z.number().int().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  status: z.enum(LLM_CALL_STATUSES),
  pipelineRunId: z.number().int().positive().nullable(),
})
export type LlmCallRecord = z.infer<typeof recordSchema>

const statusSchema = z.enum(LLM_CALL_STATUSES)

function toLlmCall(row: typeof llmCalls.$inferSelect): LlmCall {
  const status = statusSchema.safeParse(row.status)
  if (!status.success) throw new DbError('invalid_json_column', `Stored llm_calls.status "${row.status}" is not a known status`)
  return { ...row, status: status.data }
}

export function createLlmCallRepository(executor: Executor) {
  const whereKey = (key: LlmCallKey) => and(eq(llmCalls.model, key.model), eq(llmCalls.promptVersion, key.promptVersion), eq(llmCalls.inputHash, key.inputHash))
  const find = (key: LlmCallKey): LlmCall | null => {
    const row = executor.select().from(llmCalls).where(whereKey(key)).get()
    return row === undefined ? null : toLlmCall(row)
  }
  const totalFor = (runId: number) =>
    executor
      .select({ cost: sql<number>`coalesce(sum(${llmCalls.costMicrousd}), 0)`, calls: sql<number>`count(*)` })
      .from(llmCalls)
      .where(eq(llmCalls.pipelineRunId, runId))
      .get() ?? { cost: 0, calls: 0 }

  return {
    find,

    /**
     * Stores a call. If the same question was stored first by another call
     * (two pairs with identical text, asked at once), that earlier answer is
     * kept and returned: one question has one answer.
     */
    record: (input: LlmCallRecord, now: number): LlmCall => {
      const parsed = recordSchema.safeParse(input)
      if (!parsed.success) throw new DbError('invalid_input', 'An adjudicator call could not be stored: a value is out of range', { cause: parsed.error })
      executor
        .insert(llmCalls)
        .values({ ...parsed.data, createdAt: now })
        .onConflictDoNothing({ target: [llmCalls.model, llmCalls.promptVersion, llmCalls.inputHash] })
        .run()
      const stored = find(parsed.data)
      if (stored === null) throw new DbError('not_found', 'An adjudicator call was not stored')
      return stored
    },

    /** What the calls made for a run have cost so far, in millionths of a dollar, and how many there were. */
    spentByRun: (runId: number): Readonly<{ costMicrousd: number; calls: number }> => {
      const total = totalFor(runId)
      return { costMicrousd: total.cost, calls: total.calls }
    },
  }
}

export type LlmCallRepository = ReturnType<typeof createLlmCallRepository>
