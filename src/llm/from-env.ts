import { DEFAULTS } from '@/config/defaults'
import type { AppEnv } from '@/config/env'
import type { Db } from '@/db/connection'
import type { Logger } from '@/lib/logger'
import type { Adjudicator } from '@/pipeline/stages/adjudication'
import { createAdjudicator } from './adjudicator'
import type { LlmClient } from './client'

const MICROUSD_PER_USD = 1_000_000

type Options = Readonly<{ db: Db; env: AppEnv; log: Logger; now: () => number; client: LlmClient | null }>

/** The adjudicator as the settings describe it. With no client it makes no call and only returns answers already on file. */
export const adjudicatorFromEnv = ({ db, env, log, now, client }: Options): Adjudicator =>
  createAdjudicator({
    db,
    client,
    model: env.llmModel,
    effort: DEFAULTS.llm.effort,
    maxTokens: DEFAULTS.llm.maxTokens,
    capMicrousd: Math.floor(env.llmRunCapUsd * MICROUSD_PER_USD),
    maxCalls: DEFAULTS.llm.maxCallsPerRun,
    maxFailures: DEFAULTS.llm.maxFailuresPerRun,
    concurrency: DEFAULTS.llm.concurrency,
    softLimitMs: DEFAULTS.llm.softLimitMs,
    price: DEFAULTS.llm.priceMicrousdPerMTok[env.llmModel],
    limits: DEFAULTS.llm.input,
    now,
    log,
  })
