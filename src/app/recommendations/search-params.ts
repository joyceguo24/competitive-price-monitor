import { z } from 'zod'
import { RECOMMENDATION_SORTS, RECOMMENDATION_VIEWS, type RecommendationSort, type RecommendationView } from '@/db/queries/recommendation-list'
import { categoryParamSchema } from '../_categories/category-param'

/**
 * The Recommendations page keeps its category, run, strategy, view, order,
 * page and open row in the address, so a view can be bookmarked. Everything
 * in an address is untrusted: a value that does not validate is ignored,
 * never passed on.
 */

export const DEFAULT_VIEW: RecommendationView = 'changes'
export const DEFAULT_SORT: RecommendationSort = 'effect'
/** The open row's panel. Row links point at it, so opening a row moves the reader to it. */
export const RECOMMENDATION_DETAIL_ID = 'recommendation-detail'
const FIRST_PAGE = 1
const MAX_PAGE = 100_000

const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
const id = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const schema = z.object({
  category: categoryParamSchema,
  run: id,
  strategy: id,
  view: z.preprocess(first, z.enum(RECOMMENDATION_VIEWS)).catch(DEFAULT_VIEW),
  sort: z.preprocess(first, z.enum(RECOMMENDATION_SORTS)).catch(DEFAULT_SORT),
  page: z.preprocess(first, z.coerce.number().int().min(FIRST_PAGE).max(MAX_PAGE)).catch(FIRST_PAGE),
  open: id,
})

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/**
 * `runId` left out means the newest compared run of the category, `category`
 * left out the default category, and `strategyId` left out the run's first
 * strategy.
 */
export type RecommendationsView = Readonly<{
  category?: string
  runId: number | undefined
  strategyId: number | undefined
  view: RecommendationView
  sort: RecommendationSort
  page: number
  openId: number | undefined
}>

export function parseRecommendationsView(raw: RawSearchParams): RecommendationsView {
  const parsed = schema.parse(raw)
  return {
    ...(parsed.category === undefined ? {} : { category: parsed.category }),
    runId: parsed.run,
    strategyId: parsed.strategy,
    view: parsed.view,
    sort: parsed.sort,
    page: parsed.page,
    openId: parsed.open,
  }
}

/** The address of the Recommendations page for a view. */
export function recommendationsHref(view: Partial<RecommendationsView>): string {
  const params = new URLSearchParams({
    ...(view.category === undefined ? {} : { category: view.category }),
    ...(view.runId === undefined ? {} : { run: String(view.runId) }),
    ...(view.strategyId === undefined ? {} : { strategy: String(view.strategyId) }),
    ...(view.view === undefined || view.view === DEFAULT_VIEW ? {} : { view: view.view }),
    ...(view.sort === undefined || view.sort === DEFAULT_SORT ? {} : { sort: view.sort }),
    ...(view.page === undefined || view.page === FIRST_PAGE ? {} : { page: String(view.page) }),
    ...(view.openId === undefined ? {} : { open: String(view.openId) }),
  })
  const query = params.toString()
  return query === '' ? '/recommendations' : `/recommendations?${query}`
}

/** Where the recommendations of a run under a strategy download as a CSV file. */
export function exportHref(runId: number, strategyId: number): string {
  return `/api/recommendations/export?${new URLSearchParams({ run: String(runId), strategy: String(strategyId) }).toString()}`
}
