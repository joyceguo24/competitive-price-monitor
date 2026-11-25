/**
 * Tunable thresholds in one place (design doc 14.1). Logic never contains a
 * threshold literal: it receives these values, and each pipeline run stores a
 * snapshot of them in `pipeline_runs.config_snapshot`.
 */

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

export const DEFAULTS = Object.freeze({
  freshness: Object.freeze({
    /** A price older than this is stale and never drives a recommendation. */
    maxAgeMs: 10 * DAY_MS,
    /** Both sides of a comparison must be observed within this window of each other. */
    maxPairGapMs: 72 * HOUR_MS,
  }),
  serpApi: Object.freeze({
    /** Minimum gap between two calls. */
    minDelayMs: 2_000,
    /** The free plan's hourly ceiling. */
    hourlyCallLimit: 50,
    pageSize: 24,
    /** Stop paginating one query after this many pages. */
    maxPagesPerQuery: 10,
    /** Retries for a transient failure (timeout, 5xx). */
    transientRetries: 2,
    requestTimeoutMs: 60_000,
  }),
  pricing: Object.freeze({
    floorMarginBps: 1_500,
    maxChangeBps: 1_500,
    beatBps: 500,
    allowedEndings: Object.freeze([97, 99] as const),
    /** An ending is admissible within the larger of these two distances from the target. */
    endingTolerance: Object.freeze({ minCents: 5, bps: 300 }),
    /** A change smaller than the larger of these two is reported as hold. */
    deadBand: Object.freeze({ minCents: 5, bps: 100 }),
    minMatchConfidence: 0.85,
    /** Competitor pack size divided by ours, in basis points: 0.5x to 2x. */
    packRatioBps: Object.freeze({ min: 5_000, max: 20_000 }),
  }),
  sqlite: Object.freeze({
    busyTimeoutMs: 5_000,
  }),
  worker: Object.freeze({
    /** How often an idle worker looks for a queued job. */
    pollIntervalMs: 1_000,
    /** How often a running job proves it is alive. */
    heartbeatIntervalMs: 10_000,
    /** A worker that has not renewed its lease for this long is treated as gone. */
    leaseTtlMs: 60_000,
    /** A single job is stopped and failed after this long, so a hung stage cannot hold a run forever. */
    jobTimeoutMs: 30 * 60 * 1_000,
    /** How long a stage that was told to stop may take to return before the worker gives up on it. */
    stageExitGraceMs: 15_000,
    /** The placeholder stage that stands in until each real stage is built. */
    noopStage: Object.freeze({ ticks: 3, tickMs: 300 }),
  }),
  dashboard: Object.freeze({
    /** How often the pipeline page asks for status while a run is in progress. */
    statusPollMs: 2_000,
    runHistoryLimit: 10,
  }),
})

export type Defaults = typeof DEFAULTS
