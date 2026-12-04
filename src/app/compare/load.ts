import { DEFAULTS } from '@/config/defaults'
import { type OverviewGroup, SIZE_GROUPS, type SizeGroup, sizesOf } from '@/core/compare/overview'
import type { ProfileId } from '@/core/profiles/types'
import type { Executor } from '@/db/connection'
import { type CompareOverview, groupingOf, loadCompareOverview, loadPriceSpread, ourRetailerName, type PriceSpread, productIdsInGroup, profileOfRun } from '@/db/queries/compare-overview'
import { type ComparisonFilters, type ComparisonList, loadComparisonList } from '@/db/queries/comparison-list'
import { loadPricingRun, type PricingRun } from '@/db/queries/pricing-run'
import { listRootCategories } from '@/db/queries/root-categories'
import { type CategoryScope, scopeAt, scopeOf } from '../_categories/category-param'
import { type CompareView, groupKeyOf } from './search-params'

/** What the Compare page reads, in one snapshot of the database. */

export type ComparedPage = Readonly<{
  kind: 'compared'
  scope: CategoryScope
  run: PricingRun
  /** The address as the page's own links carry it: the run's category, and a group only when it is one of the run's profile's. */
  shown: CompareView
  /** Every group of the run's profile, in order. */
  groups: readonly OverviewGroup[]
  list: ComparisonList
  overview: CompareOverview | null
  ours: string | null
  spread: PriceSpread | null
}>

export type ComparePage = Readonly<{ kind: 'not_compared'; scope: CategoryScope }> | ComparedPage

const isSizeGroup = (key: string): key is SizeGroup => (SIZE_GROUPS as readonly string[]).includes(key)

/** The table narrowed to one group: batteries by their sizes, any other profile by the products its code puts in the group. */
function groupFilter(tx: Executor, run: PricingRun, group: string | undefined): Pick<ComparisonFilters, 'sizes' | 'productIds'> {
  if (group === undefined) return {}
  if (run.profile === 'batteries' && isSizeGroup(group)) return { sizes: sizesOf(group) }
  return { productIds: productIdsInGroup(tx, run.id, run.profile, group) }
}

function shownView(view: CompareView, run: PricingRun, scope: CategoryScope, page: number, size: string | undefined): CompareView {
  return {
    runId: view.runId === undefined ? undefined : run.id,
    view: view.view,
    sort: view.sort,
    page,
    ...(size === undefined ? {} : { size }),
    ...(view.rowId === undefined ? {} : { rowId: view.rowId }),
    ...(scope.param === undefined ? {} : { category: scope.param }),
  }
}

/**
 * The run the address names, whatever its category, or the newest compared
 * run of the category it names (the default one when it names none).
 */
export function loadComparePage(tx: Executor, view: CompareView): ComparePage {
  const asked = scopeOf(listRootCategories(tx), view.category)
  const run = loadPricingRun(tx, view.runId, asked.current?.id)
  if (run === null) return { kind: 'not_compared', scope: asked }
  const scope = scopeAt(asked, run.categoryId)
  const { groups } = groupingOf(run.profile)
  const size = groupKeyOf(groups, view.size)
  const filters = { runId: run.id, view: view.view, sort: view.sort, page: view.page, ...groupFilter(tx, run, size) }
  const list = loadComparisonList(tx, filters, DEFAULTS.dashboard.comparisonPageSize)
  const competitorId = run.competitors[0]?.retailer_id
  return {
    kind: 'compared',
    scope,
    run,
    shown: shownView(view, run, scope, list.page, size),
    groups,
    list,
    overview: competitorId === undefined ? null : loadCompareOverview(tx, run.id, competitorId, DEFAULTS.dashboard.gapHistogram),
    ours: ourRetailerName(tx),
    spread: view.rowId === undefined ? null : loadPriceSpread(tx, run.id, view.rowId, run.finishedAt ?? run.asOf),
  }
}

/**
 * The profile of what the page shows, for its description, read apart from
 * the page's body: the run the address names, or the category's.
 */
export function shownProfile(tx: Executor, view: CompareView): ProfileId {
  if (view.runId !== undefined) return profileOfRun(tx, view.runId)
  return scopeOf(listRootCategories(tx), view.category).current?.profile ?? 'batteries'
}
