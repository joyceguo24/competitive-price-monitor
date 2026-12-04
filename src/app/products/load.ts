import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { rootIdOfProduct } from '@/db/queries/category-scope'
import { loadMatchList, type MatchList } from '@/db/queries/match-list'
import { loadProductDetail, loadProductList, type ProductDetail, type ProductFilters, type ProductList } from '@/db/queries/product-list'
import { listRootCategories } from '@/db/queries/root-categories'
import { type CategoryScope, scopeAt, scopeOf } from '../_categories/category-param'
import type { ProductAddress, ProductView } from './search-params'

/** What the Products page reads, in one snapshot of the database. */

export type ProductsPage = Readonly<{
  scope: CategoryScope
  /** The address as the page's own links and form carry it: the category shown, left out when it is the default one. */
  shown: ProductAddress
  list: ProductList
  /** How many more products the search finds outside the products listed. */
  elsewhere: number
  open: ProductDetail | null
  /** The open product's pairs, whatever their category. */
  matches: MatchList | null
}>

/** How many more products a search finds outside the products listed, such as those set aside as not compared. */
function elsewhere(tx: Executor, filters: ProductFilters, list: ProductList): number {
  if (filters.query === undefined || (filters.scope ?? 'in') === 'all') return 0
  return loadProductList(tx, { ...filters, scope: 'all' }, 0).matching - list.matching
}

/**
 * The products of the category the address names (the default one when it
 * names none), with the filters applied. A product the address opens is shown
 * whatever its category, beside the list of its own category.
 */
export function loadProductsPage(tx: Executor, view: ProductView): ProductsPage {
  const { productListLimit, productHistoryLimit, productMatchLimit } = DEFAULTS.dashboard
  const { category: asked, ...address } = view.filters
  const opened = view.productId === undefined ? null : rootIdOfProduct(tx, view.productId)
  const scope = scopeAt(scopeOf(listRootCategories(tx), asked), opened)
  const filters: ProductFilters = { ...address, ...(scope.current === null ? {} : { categoryId: scope.current.id }) }
  const list = loadProductList(tx, filters, productListLimit)
  return {
    scope,
    shown: { ...address, ...(scope.param === undefined ? {} : { category: scope.param }) },
    list,
    elsewhere: elsewhere(tx, filters, list),
    open: view.productId === undefined ? null : loadProductDetail(tx, view.productId, productHistoryLimit),
    matches: view.productId === undefined ? null : loadMatchList(tx, { view: 'all', productId: view.productId, inForceOnly: true }, productMatchLimit),
  }
}
