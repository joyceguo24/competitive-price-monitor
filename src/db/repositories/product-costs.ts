import { asc, eq } from 'drizzle-orm'
import type { Executor } from '../connection'
import { productCosts, products } from '../schema'

export type ProductCost = Readonly<typeof productCosts.$inferSelect>

/** What the cost file says about one product. */
export type CostValues = Readonly<{
  productId: number
  unitCostCents: number
  weeklyUnits: number
  seed: number
  basisPriceCents: number
  generatedAt: number
}>

export type CostWriteOutcome = 'inserted' | 'updated' | 'unchanged'

const isSame = (row: ProductCost, values: CostValues): boolean =>
  row.unitCostCents === values.unitCostCents &&
  row.weeklyUnits === values.weeklyUnits &&
  row.seed === values.seed &&
  row.basisPriceCents === values.basisPriceCents &&
  row.generatedAt === values.generatedAt

/**
 * Simulated cost and volume (design doc 11). The cost file is the copy a
 * person may edit; this table is loaded from it and is what queries join.
 */
export function createProductCostRepository(executor: Executor) {
  return Object.freeze({
    /** The cost rows of a retailer's products, whatever their scope. */
    findByRetailer: (retailerId: number): readonly ProductCost[] =>
      executor
        .select({ cost: productCosts })
        .from(productCosts)
        .innerJoin(products, eq(products.id, productCosts.productId))
        .where(eq(products.retailerId, retailerId))
        .orderBy(asc(productCosts.productId))
        .all()
        .map((row) => row.cost),

    /** Brings a product's row in line with the file: a new row, or the row rewritten after a hand edit. Loading the same file again changes nothing. */
    write: (values: CostValues): CostWriteOutcome => {
      const current = executor.select().from(productCosts).where(eq(productCosts.productId, values.productId)).get()
      if (current === undefined) {
        executor
          .insert(productCosts)
          .values({ ...values, source: 'simulated' })
          .run()
        return 'inserted'
      }
      if (isSame(current, values)) return 'unchanged'
      const { productId, ...columns } = values
      executor.update(productCosts).set(columns).where(eq(productCosts.productId, productId)).run()
      return 'updated'
    },
  })
}

export type ProductCostRepository = ReturnType<typeof createProductCostRepository>
