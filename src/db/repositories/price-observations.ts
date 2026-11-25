import { and, desc, eq, isNull, lt } from 'drizzle-orm'
import type { PriceFact } from '@/core/prices/price-fact'
import type { Executor } from '../connection'
import { priceObservations } from '../schema'

export type PriceObservation = Readonly<typeof priceObservations.$inferSelect>

export type ObservationInput = Readonly<{
  productId: number
  snapshotId: number
  extractorVersion: number
  jobId: number | null
  pipelineRunId: number | null
  observedAt: number
  pageKind: PriceObservation['pageKind']
  price: PriceFact
  storeId: string | null
  zipCode: string | null
}>

export type RecordOutcome = 'inserted' | 'unchanged'

/**
 * Price facts are never edited (design doc 4.2). Reading the same response
 * again with the same parser changes nothing; reading it with a newer parser
 * adds a row and stamps the older one as superseded.
 */
export function createPriceObservationRepository(executor: Executor) {
  const sameReading = (input: ObservationInput) =>
    and(eq(priceObservations.snapshotId, input.snapshotId), eq(priceObservations.productId, input.productId))

  return Object.freeze({
    record: (input: ObservationInput, now: number): RecordOutcome => {
      const existing = executor
        .select({ id: priceObservations.id })
        .from(priceObservations)
        .where(and(sameReading(input), eq(priceObservations.extractorVersion, input.extractorVersion)))
        .get()
      if (existing !== undefined) return 'unchanged'
      executor
        .update(priceObservations)
        .set({ supersededAt: now })
        .where(
          and(
            sameReading(input),
            lt(priceObservations.extractorVersion, input.extractorVersion),
            isNull(priceObservations.supersededAt),
          ),
        )
        .run()
      const { price, ...columns } = input
      executor
        .insert(priceObservations)
        .values({ ...columns, ...price })
        .run()
      return 'inserted'
    },

    /** Current observations of a product, newest first. */
    findCurrentByProduct: (productId: number, limit: number): readonly PriceObservation[] =>
      executor
        .select()
        .from(priceObservations)
        .where(and(eq(priceObservations.productId, productId), isNull(priceObservations.supersededAt)))
        .orderBy(desc(priceObservations.observedAt), desc(priceObservations.id))
        .limit(limit)
        .all(),
  })
}

export type PriceObservationRepository = ReturnType<typeof createPriceObservationRepository>
