import { and, asc, eq, notInArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Executor } from '../connection'
import { DbError } from '../errors'
import { retailerCategories } from '../schema'
import type { UpsertOutcome } from './retailers'

const MAX_ENTRY_LENGTH = 2_000

const retailerCategoryInputSchema = z.object({
  retailerId: z.number().int().positive(),
  categoryId: z.number().int().positive(),
  entryUrl: z.string().trim().min(1).max(MAX_ENTRY_LENGTH),
  label: z.string().trim().min(1),
  isActive: z.boolean(),
})

export type RetailerCategoryInput = z.input<typeof retailerCategoryInputSchema>
export type RetailerCategory = Readonly<typeof retailerCategories.$inferSelect>

export function createRetailerCategoryRepository(executor: Executor) {
  return Object.freeze({
    findByRetailer: (retailerId: number): readonly RetailerCategory[] =>
      executor
        .select()
        .from(retailerCategories)
        .where(eq(retailerCategories.retailerId, retailerId))
        .orderBy(asc(retailerCategories.id))
        .all(),

    /** Turns off every active entry of a retailer that is not in the given list. Returns how many changed. */
    deactivateExcept: (retailerId: number, entryUrls: readonly string[]): number =>
      executor
        .update(retailerCategories)
        .set({ isActive: false })
        .where(
          and(
            eq(retailerCategories.retailerId, retailerId),
            eq(retailerCategories.isActive, true),
            notInArray(retailerCategories.entryUrl, [...entryUrls]),
          ),
        )
        .run().changes,

    /** Inserts or updates by (retailer, category, entry). Several entries per category are normal, and one entry may serve several categories. */
    upsert: (input: RetailerCategoryInput): Readonly<{ entry: RetailerCategory; outcome: UpsertOutcome }> => {
      const parsed = retailerCategoryInputSchema.safeParse(input)
      if (!parsed.success) {
        throw new DbError('invalid_input', 'Retailer category input is invalid', { cause: parsed.error })
      }
      const columns = parsed.data
      const existing = executor
        .select()
        .from(retailerCategories)
        .where(
          and(
            eq(retailerCategories.retailerId, columns.retailerId),
            eq(retailerCategories.categoryId, columns.categoryId),
            eq(retailerCategories.entryUrl, columns.entryUrl),
          ),
        )
        .get()
      if (existing === undefined) {
        return { entry: executor.insert(retailerCategories).values(columns).returning().get(), outcome: 'inserted' }
      }
      const isUnchanged = Object.entries(columns).every(
        ([key, value]) => existing[key as keyof typeof columns] === value,
      )
      if (isUnchanged) return { entry: existing, outcome: 'unchanged' }
      const entry = executor
        .update(retailerCategories)
        .set(columns)
        .where(eq(retailerCategories.id, existing.id))
        .returning()
        .get()
      return { entry, outcome: 'updated' }
    },
  })
}

export type RetailerCategoryRepository = ReturnType<typeof createRetailerCategoryRepository>
