import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Callout } from '@/components/ui/callout'
import { withSidePanel } from '@/components/ui/panel-layout'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import type { ProductList } from '@/db/queries/product-list'
import type { CategoryScope } from '../_categories/category-param'
import { CategorySwitcher } from '../_categories/category-switcher'
import { readDatabase } from '../_lib/web-data'
import { pipelineHref } from '../_pipeline/search-params'
import { labelsFor } from '../_profiles/labels'
import { loadProductsPage, type ProductsPage } from './load'
import { ProductDetailPanel } from './product-detail'
import { ProductFiltersForm } from './product-filters'
import { ProductTable } from './product-table'
import { type ProductAddress, parseProductView, productsHref, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Products' }

function countText(list: ProductList): string {
  return list.matching === list.rows.length
    ? `${list.matching} of ${list.collected} products`
    : `Showing the first ${list.rows.length} of ${list.matching} matching products. Narrow the filters to see the rest.`
}

/** Said under the count when a search finds products the chosen list leaves out, with the way to see them. */
function Elsewhere({ count, filters }: Readonly<{ count: number; filters: ProductAddress }>) {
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

/** What the category calls the first key matching reads: "Size" for batteries, "Capacity" for trash bags. */
const sizeNameOf = (scope: CategoryScope): string => labelsFor(scope.current?.profile ?? 'batteries').slots.size

function Products({ data }: Readonly<{ data: ProductsPage }>) {
  const { list, open, matches, shown, scope } = data
  // A product the address opens is shown even when the category has none, which happens when its own category is not on offer.
  if (list.collected === 0 && open === null) {
    return <EmptyState title="No products yet" description="Products appear here once a pipeline run has collected prices from a retailer." step="Collect" pipelineHref={pipelineHref(scope.param)} />
  }
  const isOpen = open !== null && matches !== null
  return (
    <div className="flex flex-col gap-4">
      <ProductFiltersForm filters={shown} list={list} />
      <p role="status" className="text-sm font-medium">
        {countText(list)}
      </p>
      <Elsewhere count={data.elsewhere} filters={shown} />
      <div className={withSidePanel(isOpen)}>
        <div className="min-w-0">
          {list.rows.length === 0 ? (
            <Callout tone="info">
              <p>No product matches these filters.</p>
            </Callout>
          ) : (
            <ProductTable rows={list.rows} filters={shown} openProductId={open?.id} sizeName={sizeNameOf(scope)} />
          )}
        </div>
        {isOpen ? <ProductDetailPanel product={open} filters={shown} matches={matches} /> : null}
      </div>
    </div>
  )
}

async function ProductsSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseProductView(await searchParams)
  const data = readDatabase((tx) => loadProductsPage(tx, view))
  if (data === null) return <SetupNeeded />
  return (
    <>
      <CategorySwitcher scope={data.scope} hrefOf={(category) => productsHref({ category })} />
      <Products data={data} />
    </>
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
