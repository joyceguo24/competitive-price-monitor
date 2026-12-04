import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { withSidePanel } from '@/components/ui/panel-layout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { loadMatchList } from '@/db/queries/match-list'
import { loadProductDetail, loadProductList, type ProductFilters, type ProductList } from '@/db/queries/product-list'
import { readDatabase } from '../_lib/web-data'
import { ProductDetailPanel } from './product-detail'
import { ProductFiltersForm } from './product-filters'
import { ProductTable } from './product-table'
import { parseProductView, productsHref, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Products' }

function countText(list: ProductList): string {
  return list.matching === list.rows.length
    ? `${list.matching} of ${list.collected} products`
    : `Showing the first ${list.rows.length} of ${list.matching} matching products. Narrow the filters to see the rest.`
}

/** How many more products a search finds outside the products listed, such as those set aside as not compared. */
function elsewhere(tx: Executor, filters: ProductFilters, list: ProductList): number {
  if (filters.query === undefined || (filters.scope ?? 'in') === 'all') return 0
  return loadProductList(tx, { ...filters, scope: 'all' }, 0).matching - list.matching
}

/** Said under the count when a search finds products the chosen list leaves out, with the way to see them. */
function Elsewhere({ count, filters }: Readonly<{ count: number; filters: ProductFilters }>) {
  if (count <= 0) return null
  return (
    <Callout tone="info">
      <p>
        {count === 1 ? '1 more product matches' : `${count} more products match`} the search outside this list.{' '}
        <Link href={productsHref({ ...filters, scope: 'all' })}>Show all products</Link>
      </p>
    </Callout>
  )
}

async function ProductsSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseProductView(await searchParams)
  const { productListLimit, productHistoryLimit, productMatchLimit } = DEFAULTS.dashboard
  const data = readDatabase((tx) => {
    const list = loadProductList(tx, view.filters, productListLimit)
    return {
      list,
      elsewhere: elsewhere(tx, view.filters, list),
      open: view.productId === undefined ? null : loadProductDetail(tx, view.productId, productHistoryLimit),
      matches: view.productId === undefined ? null : loadMatchList(tx, { view: 'all', productId: view.productId, inForceOnly: true }, productMatchLimit),
    }
  })
  if (data === null) return <SetupNeeded />
  const { list, open, matches } = data
  if (list.collected === 0) {
    return <EmptyState title="No products yet" description="Products appear here once a pipeline run has collected prices from a retailer." step="Collect" />
  }
  const isOpen = open !== null && matches !== null
  return (
    <div className="flex flex-col gap-4">
      <ProductFiltersForm filters={view.filters} list={list} />
      <p role="status" className="text-sm font-medium">
        {countText(list)}
      </p>
      <Elsewhere count={data.elsewhere} filters={view.filters} />
      <div className={withSidePanel(isOpen)}>
        <div className="min-w-0">
          {list.rows.length === 0 ? (
            <Callout tone="info">
              <p>No product matches these filters.</p>
            </Callout>
          ) : (
            <ProductTable rows={list.rows} filters={view.filters} openProductId={open?.id} />
          )}
        </div>
        {isOpen ? <ProductDetailPanel product={open} filters={view.filters} matches={matches} /> : null}
      </div>
    </div>
  )
}

export default function ProductsPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Products" description="Every product collected from both retailers, with its latest price and price history." />
      <Suspense fallback={<LoadingNote label="Loading products…" />}>
        <ProductsSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
