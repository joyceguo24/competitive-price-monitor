import { z } from 'zod'
import type { RootCategory } from '@/db/queries/root-categories'
import { SLUG_PATTERN } from '@/db/repositories/retailers'

/**
 * Which root category a page shows: `?category=<slug>`. A run collects,
 * matches and compares one root category, so the Pipeline, Compare,
 * Recommendations, Products and Matches pages show one at a time. The address
 * is untrusted: a slug that does not validate, or names no category on offer,
 * falls back to the default, the first root on offer.
 */

const MAX_SLUG_LENGTH = 64

/** A category's slug as the categories table stores it: lowercase words joined by hyphens. */
export const categorySlugSchema = z.string().max(MAX_SLUG_LENGTH).regex(SLUG_PATTERN)

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)

/** The `category` of a page's address: a slug, or nothing when it is missing or does not validate. */
export const categoryParamSchema = z.preprocess(first, categorySlugSchema).optional().catch(undefined)

export type CategoryScope = Readonly<{
  /** The root categories on offer, in order. The first is the default. */
  categories: readonly RootCategory[]
  /** The one the page shows; null when none is on offer. */
  current: RootCategory | null
  /** What the page's own addresses carry: the current category's slug, or nothing for the default, as every other default is left out. */
  param: string | undefined
}>

/** The `category` an address carries for a category: nothing for the default one. */
export const categoryParamOf = (categories: readonly RootCategory[], category: RootCategory | null): string | undefined =>
  category === null || category.id === categories[0]?.id ? undefined : category.slug

/** The category an address names, or the default when it names none or one not on offer. */
export function scopeOf(categories: readonly RootCategory[], requested: string | undefined): CategoryScope {
  const current = categories.find((category) => category.slug === requested) ?? categories[0] ?? null
  return { categories, current, param: categoryParamOf(categories, current) }
}

/**
 * The scope moved to the root category of something the address names on its
 * own, such as a run or a product: that thing is shown whatever the address's
 * category, so the page says which category it belongs to. Unchanged when
 * that root is not on offer, or not known.
 */
export function scopeAt(scope: CategoryScope, rootId: number | null): CategoryScope {
  const current = scope.categories.find((category) => category.id === rootId)
  return current === undefined ? scope : { ...scope, current, param: categoryParamOf(scope.categories, current) }
}
