import { and, asc, eq, ne, sql } from 'drizzle-orm'
import type { Executor } from '../connection'
import { priceRecommendations } from '../schema'

export type Recommendation = Readonly<typeof priceRecommendations.$inferSelect>
export type NewRecommendation = Readonly<Omit<typeof priceRecommendations.$inferInsert, 'id' | 'status'>>

/**
 * One row for each of our in-scope products, each strategy and each run
 * (design doc 10), holds included. A run's rows are written together and
 * replaced together.
 */
export function createRecommendationRepository(executor: Executor) {
  return Object.freeze({
    findByRun: (pipelineRunId: number): readonly Recommendation[] =>
      executor
        .select()
        .from(priceRecommendations)
        .where(eq(priceRecommendations.pipelineRunId, pipelineRunId))
        .orderBy(asc(priceRecommendations.productId), asc(priceRecommendations.strategyConfigId))
        .all(),

    /** How many of a run's recommendations a person has accepted or dismissed. Replacing the run's rows would throw those decisions away. */
    countDecidedByRun: (pipelineRunId: number): number =>
      executor
        .select({ total: sql<number>`count(*)` })
        .from(priceRecommendations)
        .where(and(eq(priceRecommendations.pipelineRunId, pipelineRunId), ne(priceRecommendations.status, 'proposed')))
        .get()?.total ?? 0,

    deleteByRun: (pipelineRunId: number): number => executor.delete(priceRecommendations).where(eq(priceRecommendations.pipelineRunId, pipelineRunId)).run().changes,

    insert: (row: NewRecommendation): void => {
      executor.insert(priceRecommendations).values(row).run()
    },
  })
}

export type RecommendationRepository = ReturnType<typeof createRecommendationRepository>
