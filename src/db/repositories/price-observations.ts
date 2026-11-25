import { and, asc, desc, eq, gt, isNotNull, isNull, lt, ne } from 'drizzle-orm'
import type { PriceFact } from '@/core/prices/price-fact'
import type { Executor } from '../connection'
import { priceObservations, products } from '../schema'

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
  /**
   * What one archived response says about one product. A response speaks once,
   * however many runs read it, so the moment it was read is not part of this.
   */
  const sameReading = (input: ObservationInput) =>
    and(eq(priceObservations.snapshotId, input.snapshotId), eq(priceObservations.productId, input.productId))

  const insert = (input: ObservationInput): PriceObservation => {
    const { price, ...columns } = input
    return executor
      .insert(priceObservations)
      .values({ ...columns, ...price })
      .returning()
      .get()
  }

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
      insert(input)
      return 'inserted'
    },

    /**
     * Adds a reading and returns it, for a source whose caller has already decided it is new. A price
     * sheet is one: a single sheet holds several dates for an item, which `record` would take for repeats.
     */
    insert,

    /** The current reading of a product at exactly this moment, from whatever source. */
    findCurrentAt: (productId: number, observedAt: number): PriceObservation | null =>
      executor
        .select()
        .from(priceObservations)
        .where(and(eq(priceObservations.productId, productId), eq(priceObservations.observedAt, observedAt), isNull(priceObservations.supersededAt)))
        .orderBy(desc(priceObservations.id))
        .get() ?? null,

    /** The newest current price of a product from before a moment: what a new price is compared with. */
    findLatestPricedBefore: (productId: number, before: number): PriceObservation | null =>
      executor
        .select()
        .from(priceObservations)
        .where(
          and(
            eq(priceObservations.productId, productId),
            lt(priceObservations.observedAt, before),
            eq(priceObservations.priceStatus, 'ok'),
            isNull(priceObservations.supersededAt),
          ),
        )
        .orderBy(desc(priceObservations.observedAt), desc(priceObservations.id))
        .get() ?? null,

    /** The oldest current price of a product from after a moment: what a back-filled price is compared with. */
    findEarliestPricedAfter: (productId: number, after: number): PriceObservation | null =>
      executor
        .select()
        .from(priceObservations)
        .where(
          and(
            eq(priceObservations.productId, productId),
            gt(priceObservations.observedAt, after),
            eq(priceObservations.priceStatus, 'ok'),
            isNull(priceObservations.supersededAt),
          ),
        )
        .orderBy(asc(priceObservations.observedAt), asc(priceObservations.id))
        .get() ?? null,

    /** Stamps a reading as replaced. The row itself is never edited or removed. */
    supersede: (id: number, now: number): void => {
      executor.update(priceObservations).set({ supersededAt: now }).where(eq(priceObservations.id, id)).run()
    },

    /** A store, other than the given one, that the retailer has prices on file for. Replaced prices count: they are history. */
    findOtherStore: (retailerId: number, storeId: string): string | null =>
      executor
        .select({ storeId: priceObservations.storeId })
        .from(priceObservations)
        .innerJoin(products, eq(products.id, priceObservations.productId))
        .where(and(eq(products.retailerId, retailerId), isNotNull(priceObservations.storeId), ne(priceObservations.storeId, storeId)))
        .limit(1)
        .get()?.storeId ?? null,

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
