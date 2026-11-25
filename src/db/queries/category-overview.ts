import type { Executor } from '../connection'
import { type Category, createCategoryRepository } from '../repositories/categories'
import { createRetailerCategoryRepository } from '../repositories/retailer-categories'
import { createRetailerRepository, type Retailer } from '../repositories/retailers'

/** What the Categories page shows: the category tree and where each retailer's data comes from. */

export type RetailerOverview = Readonly<{
  id: number
  name: string
  role: Retailer['role']
  acquireMode: Retailer['acquireMode']
  /** Null when no store is pinned yet. */
  storeId: string | null
  isActive: boolean
}>

export type CategoryOverviewRow = Readonly<{
  id: number
  name: string
  slug: string
  /** 0 for a top-level category, 1 for its children, and so on. */
  depth: number
  priority: number
  isActive: boolean
  /** Active entry points per retailer, in the order of `retailers`. */
  entryCounts: readonly number[]
}>

export type CategoryOverview = Readonly<{
  retailers: readonly RetailerOverview[]
  categories: readonly CategoryOverviewRow[]
}>

/** Parents before their children, each level in priority order. */
function flattenTree(all: readonly Category[]): readonly Readonly<{ category: Category; depth: number }>[] {
  const visit = (parentId: number | null, depth: number, seen: ReadonlySet<number>): Readonly<{ category: Category; depth: number }>[] =>
    all
      .filter((category) => category.parentId === parentId && !seen.has(category.id))
      .flatMap((category) => [{ category, depth }, ...visit(category.id, depth + 1, new Set([...seen, category.id]))])
  return visit(null, 0, new Set<number>())
}

export function loadCategoryOverview(executor: Executor): CategoryOverview {
  // Our own retailer first, then competitors.
  const retailers = [...createRetailerRepository(executor).findAll()].sort(
    (left, right) => Number(left.role !== 'self') - Number(right.role !== 'self') || left.id - right.id,
  )
  const entryRepository = createRetailerCategoryRepository(executor)
  const activeEntries = retailers.map((retailer) =>
    entryRepository.findByRetailer(retailer.id).filter((entry) => entry.isActive),
  )
  return {
    retailers: retailers.map((retailer) => ({
      id: retailer.id,
      name: retailer.name,
      role: retailer.role,
      acquireMode: retailer.acquireMode,
      storeId: retailer.storeId,
      isActive: retailer.isActive,
    })),
    categories: flattenTree(createCategoryRepository(executor).findAll()).map(({ category, depth }) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      depth,
      priority: category.priority,
      isActive: category.isActive,
      entryCounts: activeEntries.map((entries) => entries.filter((entry) => entry.categoryId === category.id).length),
    })),
  }
}
