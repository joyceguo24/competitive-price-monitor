import { sql } from 'drizzle-orm'
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { categories, products, retailers } from './catalog'
import {
  ACQUIRE_MODES,
  enumCheck,
  FETCH_TASK_STATUSES,
  JOB_STAGES,
  JOB_STATUSES,
  RUN_STATUSES,
  RUN_TRIGGERS,
  SNAPSHOT_KINDS,
  wholeNumbers,
} from './enums'

export const pipelineRuns = sqliteTable(
  'pipeline_runs',
  {
    id: integer('id').primaryKey(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    trigger: text('trigger', { enum: RUN_TRIGGERS }).notNull(),
    status: text('status', { enum: RUN_STATUSES }).notNull(),
    /** JSON: thresholds, strategy ids and algorithm versions as they stood at run start. */
    configSnapshot: text('config_snapshot').notNull(),
    /** JSON, written by the compare stage. */
    kpis: text('kpis'),
    startedAt: integer('started_at').notNull(),
    finishedAt: integer('finished_at'),
  },
  (table) => [
    enumCheck('pipeline_runs_trigger_check', table.trigger, RUN_TRIGGERS),
    enumCheck('pipeline_runs_status_check', table.status, RUN_STATUSES),
  ],
)

export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey(),
    pipelineRunId: integer('pipeline_run_id')
      .notNull()
      .references(() => pipelineRuns.id),
    stage: text('stage', { enum: JOB_STAGES }).notNull(),
    retailerId: integer('retailer_id').references(() => retailers.id),
    params: text('params'),
    status: text('status', { enum: JOB_STATUSES }).notNull().default('queued'),
    progressDone: integer('progress_done').notNull().default(0),
    progressTotal: integer('progress_total'),
    stats: text('stats'),
    errorCode: text('error_code'),
    errorDetail: text('error_detail'),
    attempt: integer('attempt').notNull().default(1),
    cancelRequested: integer('cancel_requested', { mode: 'boolean' }).notNull().default(false),
    lockedBy: text('locked_by'),
    heartbeatAt: integer('heartbeat_at'),
    queuedAt: integer('queued_at').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
  },
  (table) => [
    index('jobs_status_queued_idx').on(table.status, table.queuedAt),
    enumCheck('jobs_stage_check', table.stage, JOB_STAGES),
    enumCheck('jobs_status_check', table.status, JOB_STATUSES),
  ],
)

/**
 * The single-worker lease: at most one row. A worker takes it inside a write
 * transaction, which SQLite serializes, so two workers can never both hold it.
 * The holder renews `heartbeat_at`; a lease that is not renewed expires.
 */
export const workerLease = sqliteTable(
  'worker_lease',
  {
    id: integer('id').primaryKey(),
    workerId: text('worker_id').notNull(),
    pid: integer('pid').notNull(),
    startedAt: integer('started_at').notNull(),
    heartbeatAt: integer('heartbeat_at').notNull(),
  },
  (table) => [
    check('worker_lease_single_row_check', sql`${table.id} = 1`),
    check('worker_lease_whole_numbers_check', wholeNumbers(table.pid, table.startedAt, table.heartbeatAt)),
  ],
)

export const snapshots = sqliteTable(
  'snapshots',
  {
    id: integer('id').primaryKey(),
    retailerId: integer('retailer_id')
      .notNull()
      .references(() => retailers.id),
    kind: text('kind', { enum: SNAPSHOT_KINDS }).notNull(),
    /** The request without its API key, or the imported file's name. */
    url: text('url').notNull(),
    /** Relative to `data/raw`. */
    path: text('path').notNull(),
    contentHash: text('content_hash').notNull(),
    byteSize: integer('byte_size').notNull(),
    storeIdSeen: text('store_id_seen'),
    capturedAt: integer('captured_at').notNull(),
    captureMode: text('capture_mode', { enum: ACQUIRE_MODES }).notNull(),
  },
  (table) => [
    uniqueIndex('snapshots_hash_url_unique').on(table.contentHash, table.url),
    enumCheck('snapshots_kind_check', table.kind, SNAPSHOT_KINDS),
    enumCheck('snapshots_capture_mode_check', table.captureMode, ACQUIRE_MODES),
    check('snapshots_byte_size_check', sql`${table.byteSize} >= 0`),
  ],
)

export const fetchTasks = sqliteTable(
  'fetch_tasks',
  {
    id: integer('id').primaryKey(),
    pipelineRunId: integer('pipeline_run_id')
      .notNull()
      .references(() => pipelineRuns.id),
    retailerId: integer('retailer_id')
      .notNull()
      .references(() => retailers.id),
    /** The job that last worked this task. */
    jobId: integer('job_id').references(() => jobs.id),
    url: text('url').notNull(),
    kind: text('kind', { enum: SNAPSHOT_KINDS }).notNull(),
    productId: integer('product_id').references(() => products.id),
    status: text('status', { enum: FETCH_TASK_STATUSES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    httpStatus: integer('http_status'),
    outcomeCode: text('outcome_code'),
    snapshotId: integer('snapshot_id').references(() => snapshots.id),
    fetchedAt: integer('fetched_at'),
  },
  (table) => [
    uniqueIndex('fetch_tasks_run_retailer_url_unique').on(table.pipelineRunId, table.retailerId, table.url),
    enumCheck('fetch_tasks_kind_check', table.kind, SNAPSHOT_KINDS),
    enumCheck('fetch_tasks_status_check', table.status, FETCH_TASK_STATUSES),
  ],
)
