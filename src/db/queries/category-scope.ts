import { eq, inArray, type SQL } from 'drizzle-orm'
import type { Executor } from '../connection'
import { createCategoryRepository } from '../repositories/categories'
import { matches, products } from '../schema'

/**
 * Which rows belong to a root category. A run files the products it collects
 * under its root, so a product belongs to the root its category is, or sits
 * under, and a pair to the root of our product in it.
 */

/** A product of the root category: its category is the root or one switched on below it. */
export function productInCategory(executor: Executor, rootId: number): SQL {
  return inArray(products.categoryId, [...createCategoryRepository(executor).findActiveSubtreeIds(rootId)])
}

/** A pair whose product of ours belongs to the root category. */
export function pairInCategory(executor: Executor, rootId: number): SQL {
  return inArray(matches.sourceProductId, executor.select({ id: products.id }).from(products).where(productInCategory(executor, rootId)))
}

/** The root a category sits under (itself for a root); null when there is none on file. A parent loop in the data ends the climb. */
export function rootIdOf(executor: Executor, categoryId: number | null): number | null {
  const repository = createCategoryRepository(executor)
  const climb = (id: number, seen: ReadonlySet<number>): number | null => {
    const category = repository.findById(id)
    if (category === null) return null
    return category.parentId === null || seen.has(category.parentId) ? category.id : climb(category.parentId, new Set([...seen, category.id]))
  }
  return categoryId === null ? null : climb(categoryId, new Set())
}

/** The root category a product was collected under; null for an unknown product or one with no category. */
export function rootIdOfProduct(executor: Executor, productId: number): number | null {
  const row = executor.select({ categoryId: products.categoryId }).from(products).where(eq(products.id, productId)).get()
  return rootIdOf(executor, row?.categoryId ?? null)
}

/** The root category of a pair: its product of ours'. */
export function rootIdOfPair(executor: Executor, matchId: number): number | null {
  const row = executor.select({ productId: matches.sourceProductId }).from(matches).where(eq(matches.id, matchId)).get()
  return row === undefined ? null : rootIdOfProduct(executor, row.productId)
}
