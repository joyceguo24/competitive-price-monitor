import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { createDirectoryReplaySource } from '@/acquire/replay-directory'
import { withDelay } from '@/acquire/replay-source'
import { createSerpApiSource } from '@/acquire/serpapi-source'
import { createSnapshotStore } from '@/acquire/snapshot-store'
import { DEFAULTS } from '@/config/defaults'
import type { AppEnv } from '@/config/env'
import { MATCH_ALGORITHM_VERSION } from '@/core/match/types'
import { normalizeProduct } from '@/core/normalize/normalize'
import { NORMALIZER_VERSION } from '@/core/normalize/version'
import type { Db } from '@/db/connection'
import { createRetailerRepository } from '@/db/repositories/retailers'
import type { Logger } from '@/lib/logger'
import { adjudicatorFromEnv } from '@/llm/from-env'
import type { LlmClient } from '@/llm/client'
import { createNoopHandlers } from '../noop-stage'
import type { StageHandler, StageHandlers } from '../stage'
import { createAcquireStage } from './acquire'
import { createExtractStage } from './extract'
import { createImportAcquireStage } from './import-acquire'
import { createImportExtractStage } from './import-extract'
import { createMatchStage } from './match'
import { createNormalizeStage } from './normalize'
import { createPricingStages } from './pricing-handlers'
import type { ConnectProvider } from './provider'

/** The stages the worker runs. A collect job that names no retailer has nothing to do and runs as a placeholder. */

export type StageHandlerOptions = Readonly<{
  db: Db
  env: AppEnv
  log: Logger
  now?: () => number
  /** The client the adjudicator calls. Left out, there is none: answers on file are used and other pairs wait for a person. */
  llmClient?: LlmClient | null
}>


const RAW_FOLDER = 'raw'

export function createProviderConnector(env: AppEnv, log: Logger): ConnectProvider {
  const { serpApi } = DEFAULTS
  return (retailer) => {
    if (env.acquireReplayDir !== undefined) {
      log.warn('acquire_replay_mode', { retailer: retailer.slug, note: 'answering from saved responses, not the network' })
      return { source: withDelay(createDirectoryReplaySource(env.acquireReplayDir), env.acquireReplayDelayMs), fetchAllowance: null, minDelayMs: 0 }
    }
    if (env.serpApiKey === undefined) return null
    // A retailer may ask for a slower pace, never a faster one.
    const minDelayMs = Math.max(serpApi.minDelayMs, retailer.pacing?.min_delay_ms ?? 0)
    const source = createSerpApiSource({
      apiKey: env.serpApiKey,
      allowedHosts: retailer.allowedHosts,
      timeoutMs: serpApi.requestTimeoutMs,
      maxResponseBytes: serpApi.maxResponseBytes,
      transientRetries: serpApi.transientRetries,
      // A retry is a call like any other: it keeps the pace.
      retryDelayMs: Math.max(serpApi.retryDelayMs, minDelayMs),
      log,
    })
    return { source, fetchAllowance: source.fetchAllowance, minDelayMs }
  }
}

export function createStageHandlers(options: StageHandlerOptions): StageHandlers {
  const { db, env, log } = options
  const { serpApi } = DEFAULTS
  const now = options.now ?? Date.now
  const llmClient = options.llmClient ?? null
  // A key with no client would otherwise be ignored without a word.
  if (llmClient === null && env.anthropicApiKey !== undefined) {
    log.warn('adjudicator_not_connected', { note: 'ANTHROPIC_API_KEY is set but no Claude API client is installed, so pairs the rules cannot settle wait for review' })
  }
  const snapshots = createSnapshotStore(path.join(env.dataDir, RAW_FOLDER))
  const acquire = createAcquireStage({
    db,
    snapshots,
    connect: createProviderConnector(env, log),
    limits: {
      monthlyBudget: env.serpApiMonthlyCallBudget,
      hourlyLimit: serpApi.hourlyCallLimit,
      pageSize: serpApi.pageSize,
      maxPagesPerQuery: serpApi.maxPagesPerQuery,
      estimatedPagesPerQuery: serpApi.estimatedPagesPerQuery,
      maxDetailCallsPerRun: env.serpApiMaxDetailCallsPerRun ?? serpApi.maxDetailCallsPerRun,
      minDoneRatioBps: serpApi.minDoneRatioBps,
      maxFailedPagesInRow: serpApi.maxFailedPagesInRow,
      maxFailedDetailCallsInRow: serpApi.maxFailedDetailCallsInRow,
      softJobLimitMs: serpApi.softJobLimitMs,
    },
    now,
    sleep: (ms, signal) => delay(ms, undefined, { signal }).then(() => undefined),
    log,
  })
  const extract = createExtractStage({
    db,
    snapshots,
    minParseYieldBps: serpApi.minParseYieldBps,
    maxHiddenPriceBps: serpApi.maxHiddenPriceBps,
    maxStockElsewhereBps: serpApi.maxStockElsewhereBps,
    minStockSample: serpApi.minStockSample,
    maxDelistShareBps: serpApi.maxDelistShareBps,
    pageSize: serpApi.pageSize,
    now,
    log,
  })
  const importDeps = { db, snapshots, dataDir: env.dataDir, source: env.lowesImportSource, settings: DEFAULTS.priceSheet, now, log }
  const importAcquire = createImportAcquireStage(importDeps)
  const importExtract = createImportExtractStage(importDeps)
  const normalize = createNormalizeStage({
    db,
    version: NORMALIZER_VERSION,
    normalize: normalizeProduct,
    writeBatchSize: DEFAULTS.normalize.writeBatchSize,
    minCompleteBps: DEFAULTS.normalize.minCompleteBps,
    reportLimit: DEFAULTS.normalize.reportLimit,
    now,
    log,
  })
  const match = createMatchStage({
    db,
    version: MATCH_ALGORITHM_VERSION,
    settings: { confidence: DEFAULTS.match.confidence, comparableFanOut: DEFAULTS.match.comparableFanOut },
    minAutoConfidence: DEFAULTS.match.minAutoConfidence,
    adjudicator: adjudicatorFromEnv({ db, env, log, now, client: llmClient }),
    writeBatchSize: DEFAULTS.match.writeBatchSize,
    now,
    log,
  })
  const placeholders = createNoopHandlers(DEFAULTS.worker.noopStage)
  // A retailer's prices come from a data API or from a hand-entered sheet; each has its own two stages.
  const byAcquireMode = (api: StageHandler, imported: StageHandler, placeholder: StageHandler): StageHandler => (context) => {
    const retailerId = context.job.retailerId
    const retailer = retailerId === null ? null : createRetailerRepository(db).findById(retailerId)
    if (retailer === null) return placeholder(context)
    return retailer.acquireMode === 'api' ? api(context) : imported(context)
  }
  return Object.freeze({
    acquire: byAcquireMode(acquire, importAcquire, placeholders.acquire),
    extract: byAcquireMode(extract, importExtract, placeholders.extract),
    normalize,
    match,
    ...createPricingStages({ db, env, log, now }),
  })
}
