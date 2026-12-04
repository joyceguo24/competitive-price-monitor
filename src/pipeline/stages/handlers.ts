import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { createDirectReplaySource } from '@/acquire/direct-replay'
import { createDirectSource } from '@/acquire/direct-source'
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
import { type ConnectDirect, createDirectAcquireStage } from './direct-acquire'
import { createDirectExtractStage } from './direct-extract'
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

/** In replay mode each retailer answers from its own folder under the replay folder, named by its slug. */
const replayFolderOf = (replayDir: string, slug: string): string => path.join(replayDir, slug)

export function createProviderConnector(env: AppEnv, log: Logger): ConnectProvider {
  const { serpApi } = DEFAULTS
  return (retailer) => {
    if (env.acquireReplayDir !== undefined) {
      log.warn('acquire_replay_mode', { retailer: retailer.slug, note: 'answering from saved responses, not the network' })
      const source = createDirectoryReplaySource(replayFolderOf(env.acquireReplayDir, retailer.slug))
      return { source: withDelay(source, env.acquireReplayDelayMs), fetchAllowance: null, minDelayMs: 0 }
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

/**
 * The source that reads a retailer's own site (decision 21): its saved pages
 * in replay mode, its live pages otherwise, at the pace set for the retailer.
 */
export function createDirectConnector(env: AppEnv, log: Logger): ConnectDirect {
  const { direct } = DEFAULTS
  return (retailer) => {
    // A retailer may ask for a slower pace, never a faster one.
    const minDelayMs = Math.max(direct.minDelayMs, retailer.pacing?.min_delay_ms ?? 0)
    if (env.acquireReplayDir !== undefined) {
      log.warn('acquire_replay_mode', { retailer: retailer.slug, note: 'answering from saved pages, not the network' })
      return { source: withDelay(createDirectReplaySource(replayFolderOf(env.acquireReplayDir, retailer.slug)), env.acquireReplayDelayMs), minDelayMs: 0 }
    }
    const source = createDirectSource({
      allowedHosts: retailer.allowedHosts,
      userAgent: direct.userAgent,
      timeoutMs: direct.requestTimeoutMs,
      maxResponseBytes: direct.maxResponseBytes,
      maxRedirects: direct.maxRedirects,
    })
    return { source, minDelayMs }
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
      categoryLimits: serpApi.categoryLimits,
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
  const { direct } = DEFAULTS
  const directAcquire = createDirectAcquireStage({
    db,
    snapshots,
    connect: createDirectConnector(env, log),
    limits: {
      minDelayMs: direct.minDelayMs,
      maxCrawlDelayMs: direct.maxCrawlDelayMs,
      maxProductPagesPerRun: direct.maxProductPagesPerRun,
      maxSitemapFiles: direct.maxSitemapFiles,
      discoveryMaxAgeMs: direct.discoveryMaxAgeMs,
      softJobLimitMs: direct.softJobLimitMs,
      maxFailedInRow: direct.maxFailedInRow,
      blockForMs: direct.blockForMs,
    },
    robotsAgentToken: direct.robotsAgentToken,
    now,
    sleep: (ms, signal) => delay(ms, undefined, { signal }).then(() => undefined),
    log,
  })
  const directExtract = createDirectExtractStage({ db, snapshots, minProductDataBps: direct.minProductDataBps, now, log })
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
  // A retailer's prices come from a data API, from a hand-entered sheet, or from its own site; each has its own two stages.
  const byAcquireMode = (stages: Readonly<Record<'api' | 'import' | 'direct', StageHandler>>, placeholder: StageHandler): StageHandler => (context) => {
    const retailerId = context.job.retailerId
    const retailer = retailerId === null ? null : createRetailerRepository(db).findById(retailerId)
    if (retailer === null) return placeholder(context)
    return stages[retailer.acquireMode](context)
  }
  return Object.freeze({
    acquire: byAcquireMode({ api: acquire, import: importAcquire, direct: directAcquire }, placeholders.acquire),
    extract: byAcquireMode({ api: extract, import: importExtract, direct: directExtract }, placeholders.extract),
    normalize,
    match,
    ...createPricingStages({ db, env, log, now }),
  })
}
