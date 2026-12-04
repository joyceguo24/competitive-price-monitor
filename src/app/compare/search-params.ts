import { z } from 'zod'
import type { OverviewGroup } from '@/core/compare/overview'
import { COMPARISON_SORTS, COMPARISON_VIEWS, type ComparisonSort, type ComparisonView } from '@/db/queries/comparison-list'
import { categoryParamSchema } from '../_categories/category-param'

/**
 * The Compare page keeps its category, run, view, order and page in the
 * address, so a view can be bookmarked. Everything in an address is
 * untrusted: a value that does not validate is ignored, never passed on.
 */

export const DEFAULT_VIEW: ComparisonView = 'all'
export const DEFAULT_SORT: ComparisonSort = 'gap_desc'
const FIRST_PAGE = 1
const MAX_PAGE = 100_000
/** Longer than any group's key. A key is checked against the run's profile once the run is known. */
const MAX_GROUP_KEY_LENGTH = 64

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
const id = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const schema = z.object({
  category: categoryParamSchema,
  run: id,
  view: z.preprocess(first, z.enum(COMPARISON_VIEWS)).catch(DEFAULT_VIEW),
  sort: z.preprocess(first, z.enum(COMPARISON_SORTS)).catch(DEFAULT_SORT),
  page: z.preprocess(first, z.coerce.number().int().min(FIRST_PAGE).max(MAX_PAGE)).catch(FIRST_PAGE),
  size: z.preprocess(first, z.string().min(1).max(MAX_GROUP_KEY_LENGTH)).optional().catch(undefined),
  row: id,
})

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/**
 * `runId` left out means the newest compared run of the category; `category`
 * left out means the default category. `size` narrows the table to one group
 * of the run's profile (a battery size, a kind of bag), by its key; `rowId` is
 * the comparison whose price spread is drawn.
 */
export type CompareView = Readonly<{ runId: number | undefined; view: ComparisonView; sort: ComparisonSort; page: number; size?: string; rowId?: number; category?: string }>

export function parseCompareView(raw: RawSearchParams): CompareView {
  const parsed = schema.parse(raw)
  return {
    runId: parsed.run,
    view: parsed.view,
    sort: parsed.sort,
    page: parsed.page,
    ...(parsed.size === undefined ? {} : { size: parsed.size }),
    ...(parsed.row === undefined ? {} : { rowId: parsed.row }),
    ...(parsed.category === undefined ? {} : { category: parsed.category }),
  }
}

/** The group the address names, when it is one of the profile's groups; otherwise none, never passed on. */
export const groupKeyOf = (groups: readonly OverviewGroup[], key: string | undefined): string | undefined => (groups.some((group) => group.key === key) ? key : undefined)

/** The address of the Compare page for a view. */
export function compareHref(view: Partial<CompareView>): string {
  const params = new URLSearchParams({
    ...(view.category === undefined ? {} : { category: view.category }),
    ...(view.runId === undefined ? {} : { run: String(view.runId) }),
    ...(view.view === undefined || view.view === DEFAULT_VIEW ? {} : { view: view.view }),
    ...(view.sort === undefined || view.sort === DEFAULT_SORT ? {} : { sort: view.sort }),
    ...(view.page === undefined || view.page === FIRST_PAGE ? {} : { page: String(view.page) }),
    ...(view.size === undefined ? {} : { size: view.size }),
    ...(view.rowId === undefined ? {} : { row: String(view.rowId) }),
  })
  const query = params.toString()
  return query === '' ? '/compare' : `/compare?${query}`
}
