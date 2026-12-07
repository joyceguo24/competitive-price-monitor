import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { rootIdOfPair, rootIdOfProduct } from '@/db/queries/category-scope'
import { loadMatchList, type MatchList } from '@/db/queries/match-list'
import { listRootCategories } from '@/db/queries/root-categories'
import { type CategoryScope, scopeAt, scopeOf } from '../_categories/category-param'
import type { MatchAddress } from './search-params'

/** What the Matches page reads, in one snapshot of the database. */

export type MatchesPage = Readonly<{
  scope: CategoryScope
  /** The address as the page's own links carry it: the category shown, left out when it is the default one. */
  shown: MatchAddress
  list: MatchList
}>

/** The root category of the pair or product an address is narrowed to; null when it names neither. */
function namedRootId(tx: Executor, address: MatchAddress): number | null {
  if (address.matchId !== undefined) return rootIdOfPair(tx, address.matchId)
  return address.productId === undefined ? null : rootIdOfProduct(tx, address.productId)
}

/**
 * The pairs of the category the address names (the default one when it names
 * none). An address narrowed to one pair or one product names it outright, so
 * the page shows the category it belongs to.
 */
export function loadMatchesPage(tx: Executor, address: MatchAddress): MatchesPage {
  const scope = scopeAt(scopeOf(listRootCategories(tx), address.category), namedRootId(tx, address))
  const narrowing = { view: address.view, matchId: address.matchId, productId: address.productId }
  return {
    scope,
    shown: { ...narrowing, category: scope.param },
    list: loadMatchList(tx, { ...narrowing, categoryId: scope.current?.id }, DEFAULTS.dashboard.matchListLimit),
  }
}
