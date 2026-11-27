import { asc, eq } from 'drizzle-orm'
import type { Executor } from '../connection'
import { comparisons } from '../schema'

export type Comparison = Readonly<typeof comparisons.$inferSelect>
export type NewComparison = Readonly<Omit<typeof comparisons.$inferInsert, 'id'>>

/**
 * One row for each of our in-scope products, each competitor and each run
 * (design doc 9). A run's rows are written together and replaced together:
 * comparing a run again never leaves half of the old rows behind.
 */
export function createComparisonRepository(executor: Executor) {
  return Object.freeze({
    findByRun: (pipelineRunId: number): readonly Comparison[] =>
      executor
        .select()
        .from(comparisons)
        .where(eq(comparisons.pipelineRunId, pipelineRunId))
        .orderBy(asc(comparisons.sourceProductId), asc(comparisons.competitorRetailerId))
        .all(),

    /** Removes a run's rows. Its recommendations point at them and must be removed first. */
    deleteByRun: (pipelineRunId: number): number => executor.delete(comparisons).where(eq(comparisons.pipelineRunId, pipelineRunId)).run().changes,

    insert: (row: NewComparison): void => {
      executor.insert(comparisons).values(row).run()
    },
  })
}

export type ComparisonRepository = ReturnType<typeof createComparisonRepository>
