import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { PROFILE_IDS } from '@/core/profiles/types'
import type { Executor } from '../connection'
import { DbError } from '../errors'
import { categories } from '../schema'
import { SLUG_PATTERN, type UpsertOutcome } from './retailers'

export const MAX_PRIORITY = 999

const categoryInputSchema = z.object({
  slug: z.string().regex(SLUG_PATTERN),
  name: z.string().trim().min(1),
  /** Slug of the parent category, or null for a root. */
  parentSlug: z.string().regex(SLUG_PATTERN).nullable(),
  /** How the category's products are read, matched and grouped: one of the profiles the code knows (`src/core/profiles`). */
  matchingProfile: z.enum(PROFILE_IDS),
  priority: z.number().int().min(0).max(MAX_PRIORITY),
  isActive: z.boolean(),
})

export type CategoryInput = z.input<typeof categoryInputSchema>
export type Category = Readonly<typeof categories.$inferSelect>

export function createCategoryRepository(executor: Executor) {
  const findById = (id: number): Category | null =>
    executor.select().from(categories).where(eq(categories.id, id)).get() ?? null

  const findBySlug = (slug: string): Category | null =>
    executor.select().from(categories).where(eq(categories.slug, slug)).get() ?? null

  /**
   * SQLite cannot express "no cycles", so it is enforced here: walking up from
   * the proposed parent must never reach the category being saved.
   */
  const assertNoCycle = (categoryId: number, parentId: number | null): void => {
    const seen = new Set<number>([categoryId])
    let cursor = parentId
    while (cursor !== null) {
      if (seen.has(cursor)) {
        throw new DbError('category_cycle', 'A category cannot be its own ancestor')
      }
      seen.add(cursor)
      cursor = findById(cursor)?.parentId ?? null
    }
  }

  const resolveParentId = (parentSlug: string | null): number | null => {
    if (parentSlug === null) return null
    const parent = findBySlug(parentSlug)
    if (parent === null) {
      throw new DbError('not_found', `Parent category "${parentSlug}" does not exist`)
    }
    return parent.id
  }

  return Object.freeze({
    findAll: (): readonly Category[] =>
      executor.select().from(categories).orderBy(asc(categories.priority), asc(categories.slug)).all(),

    findById,
    findBySlug,

    /** The category and every active category below it. */
    findActiveSubtreeIds: (rootId: number): readonly number[] => {
      // `path` guards against a parent loop in the data, which SQLite cannot rule out.
      const below = (id: number, path: ReadonlySet<number>): readonly number[] => [
        id,
        ...executor
          .select()
          .from(categories)
          .where(eq(categories.parentId, id))
          .all()
          .filter((child) => child.isActive && !path.has(child.id))
          .flatMap((child) => below(child.id, new Set([...path, child.id]))),
      ]
      return below(rootId, new Set([rootId]))
    },

    findChildren: (parentId: number): readonly Category[] =>
      executor
        .select()
        .from(categories)
        .where(eq(categories.parentId, parentId))
        .orderBy(asc(categories.priority), asc(categories.slug))
        .all(),

    setActive: (id: number, isActive: boolean, now: number): Category => {
      const category = executor
        .update(categories)
        .set({ isActive, updatedAt: now })
        .where(eq(categories.id, id))
        .returning()
        .get()
      if (category === undefined) throw new DbError('not_found', `Category ${id} does not exist`)
      return category
    },

    setPriority: (id: number, priority: number, now: number): Category => {
      if (!Number.isInteger(priority) || priority < 0 || priority > MAX_PRIORITY) {
        throw new DbError('invalid_input', `Priority must be a whole number from 0 to ${MAX_PRIORITY}`)
      }
      const category = executor
        .update(categories)
        .set({ priority, updatedAt: now })
        .where(eq(categories.id, id))
        .returning()
        .get()
      if (category === undefined) throw new DbError('not_found', `Category ${id} does not exist`)
      return category
    },

    /** Inserts or updates by slug. A row that already holds these values is left untouched. */
    upsertBySlug: (input: CategoryInput, now: number): Readonly<{ category: Category; outcome: UpsertOutcome }> => {
      const parsed = categoryInputSchema.safeParse(input)
      if (!parsed.success) {
        throw new DbError('invalid_input', 'Category input is invalid', { cause: parsed.error })
      }
      const { parentSlug, ...rest } = parsed.data
      const columns = { ...rest, parentId: resolveParentId(parentSlug) }
      const existing = findBySlug(columns.slug)
      if (existing === null) {
        const category = executor
          .insert(categories)
          .values({ ...columns, createdAt: now, updatedAt: now })
          .returning()
          .get()
        return { category, outcome: 'inserted' }
      }
      const isUnchanged = Object.entries(columns).every(
        ([key, value]) => existing[key as keyof typeof columns] === value,
      )
      if (isUnchanged) return { category: existing, outcome: 'unchanged' }
      assertNoCycle(existing.id, columns.parentId)
      const category = executor
        .update(categories)
        .set({ ...columns, updatedAt: now })
        .where(eq(categories.id, existing.id))
        .returning()
        .get()
      return { category, outcome: 'updated' }
    },
  })
}

export type CategoryRepository = ReturnType<typeof createCategoryRepository>
