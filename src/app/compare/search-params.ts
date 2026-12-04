import { z } from 'zod'
import { SIZE_GROUPS, type SizeGroup } from '@/core/compare/overview'
import { COMPARISON_SORTS, COMPARISON_VIEWS, type ComparisonSort, type ComparisonView } from '@/db/queries/comparison-list'

/**
 * The Compare page keeps its run, view, order and page in the address, so a
 * view can be bookmarked. Everything in an address is untrusted: a value that
 * does not validate is ignored, never passed on.
 */

export const DEFAULT_VIEW: ComparisonView = 'all'
export const DEFAULT_SORT: ComparisonSort = 'gap_desc'
const FIRST_PAGE = 1
const MAX_PAGE = 100_000

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
const id = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const schema = z.object({
  run: id,
  view: z.preprocess(first, z.enum(COMPARISON_VIEWS)).catch(DEFAULT_VIEW),
  sort: z.preprocess(first, z.enum(COMPARISON_SORTS)).catch(DEFAULT_SORT),
  page: z.preprocess(first, z.coerce.number().int().min(FIRST_PAGE).max(MAX_PAGE)).catch(FIRST_PAGE),
  size: z.preprocess(first, z.enum(SIZE_GROUPS)).optional().catch(undefined),
  row: id,
})

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/**
 * `runId` left out means the newest run that has been compared. `size` narrows
 * the table to one size group; `rowId` is the comparison whose price spread is
 * drawn.
 */
export type CompareView = Readonly<{ runId: number | undefined; view: ComparisonView; sort: ComparisonSort; page: number; size?: SizeGroup; rowId?: number }>

export function parseCompareView(raw: RawSearchParams): CompareView {
  const parsed = schema.parse(raw)
  return {
    runId: parsed.run,
    view: parsed.view,
    sort: parsed.sort,
    page: parsed.page,
    ...(parsed.size === undefined ? {} : { size: parsed.size }),
    ...(parsed.row === undefined ? {} : { rowId: parsed.row }),
  }
}

/** The address of the Compare page for a view. */
export function compareHref(view: Partial<CompareView>): string {
  const params = new URLSearchParams({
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
