import { and, desc, eq, inArray } from 'drizzle-orm'
import { ACTIVE_RUN_STATUSES, type RunStatus } from '@/core/runs/stepper'
import type { Executor } from '../connection'
import { parseJsonColumn, readJsonColumn, type RunConfigSnapshot, runConfigSnapshotSchema, serializeJsonColumn } from '../json-columns'
import { type RunKpis, runKpisSchema } from '../pricing-json'
import { pipelineRuns, type RUN_TRIGGERS } from '../schema'

export type PipelineRun = Readonly<{
  id: number
  categoryId: number
  trigger: (typeof RUN_TRIGGERS)[number]
  status: RunStatus
  config: Readonly<RunConfigSnapshot>
  startedAt: number
  finishedAt: number | null
}>

type RunRow = typeof pipelineRuns.$inferSelect

const MAX_HISTORY = 100

function toRun(row: RunRow): PipelineRun {
  return Object.freeze({
    id: row.id,
    categoryId: row.categoryId,
    trigger: row.trigger,
    status: row.status,
    config: parseJsonColumn(runConfigSnapshotSchema, row.configSnapshot, 'pipeline_runs.config_snapshot'),
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  })
}

export function createPipelineRunRepository(executor: Executor) {
  const isActive = inArray(pipelineRuns.status, [...ACTIVE_RUN_STATUSES])

  return Object.freeze({
    create: (
      input: Readonly<{ categoryId: number; trigger: PipelineRun['trigger']; config: RunConfigSnapshot }>,
      now: number,
    ): PipelineRun =>
      toRun(
        executor
          .insert(pipelineRuns)
          .values({
            categoryId: input.categoryId,
            trigger: input.trigger,
            status: 'running',
            configSnapshot: serializeJsonColumn(
              runConfigSnapshotSchema,
              input.config,
              'pipeline_runs.config_snapshot',
            ),
            startedAt: now,
          })
          .returning()
          .get(),
      ),

    findById: (id: number): PipelineRun | null => {
      const row = executor.select().from(pipelineRuns).where(eq(pipelineRuns.id, id)).get()
      return row === undefined ? null : toRun(row)
    },

    findActiveByCategory: (categoryId: number): PipelineRun | null => {
      const row = executor
        .select()
        .from(pipelineRuns)
        .where(and(eq(pipelineRuns.categoryId, categoryId), isActive))
        .get()
      return row === undefined ? null : toRun(row)
    },

    /** Most recent first. */
    findRecentByCategory: (categoryId: number, limit: number): readonly PipelineRun[] =>
      executor
        .select()
        .from(pipelineRuns)
        .where(eq(pipelineRuns.categoryId, categoryId))
        .orderBy(desc(pipelineRuns.id))
        .limit(Math.max(1, Math.min(limit, MAX_HISTORY)))
        .all()
        .map(toRun),

    /** The run's comparison figures, or null when it has none or they are not in today's shape. */
    findKpis: (id: number): RunKpis | null => {
      const row = executor.select({ kpis: pipelineRuns.kpis }).from(pipelineRuns).where(eq(pipelineRuns.id, id)).get()
      return row === undefined || row.kpis === null ? null : readJsonColumn(runKpisSchema, row.kpis)
    },

    /** Stores the comparison figures. Allowed on an ended run too: comparing it again replaces them, and `computed_at` says when. */
    setKpis: (id: number, kpis: RunKpis): void => {
      executor
        .update(pipelineRuns)
        .set({ kpis: serializeJsonColumn(runKpisSchema, kpis, 'pipeline_runs.kpis') })
        .where(eq(pipelineRuns.id, id))
        .run()
    },

    /**
     * Moves an active run to a new status. A finished run is never rewritten,
     * so this returns false when the run had already ended.
     */
    setStatus: (id: number, status: RunStatus, now: number): boolean =>
      executor
        .update(pipelineRuns)
        .set({ status, finishedAt: ACTIVE_RUN_STATUSES.includes(status) ? null : now })
        .where(and(eq(pipelineRuns.id, id), isActive))
        .run().changes === 1,
  })
}

export type PipelineRunRepository = ReturnType<typeof createPipelineRunRepository>
