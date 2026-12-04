import { z } from 'zod'
import { MATCH_VIEWS, type MatchFilters, type MatchView } from '@/db/queries/match-list'
import { categoryParamSchema } from '../_categories/category-param'

/**
 * The Matches page keeps its category, tab and any narrowing in the address,
 * so a view can be bookmarked and linked to from a product. Everything in an
 * address is untrusted: a value that does not validate is ignored, never
 * passed on.
 */

export const DEFAULT_VIEW: MatchView = 'queue'
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
const id = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const schema = z.object({
  category: categoryParamSchema,
  view: z.preprocess(first, z.enum(MATCH_VIEWS)).catch(DEFAULT_VIEW),
  match: id,
  product: id,
})

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/** What the address holds: a tab, any narrowing, and the category by its slug (left out for the default one). */
export type MatchAddress = Readonly<Pick<MatchFilters, 'view' | 'matchId' | 'productId'> & { category?: string }>

export function parseMatchFilters(raw: RawSearchParams): MatchAddress {
  const parsed = schema.parse(raw)
  return {
    view: parsed.view,
    ...(parsed.match === undefined ? {} : { matchId: parsed.match }),
    ...(parsed.product === undefined ? {} : { productId: parsed.product }),
    ...(parsed.category === undefined ? {} : { category: parsed.category }),
  }
}

/** The address of the Matches page for a tab, optionally narrowed to one pair or one product. */
export function matchesHref(filters: MatchAddress): string {
  const params = new URLSearchParams({
    ...(filters.category === undefined ? {} : { category: filters.category }),
    ...(filters.view === DEFAULT_VIEW ? {} : { view: filters.view }),
    ...(filters.matchId === undefined ? {} : { match: String(filters.matchId) }),
    ...(filters.productId === undefined ? {} : { product: String(filters.productId) }),
  })
  const query = params.toString()
  return query === '' ? '/matches' : `/matches?${query}`
}
