import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadMatchList } from '@/db/queries/match-list'
import { loadProductDetail, loadProductList } from '@/db/queries/product-list'
import { readDatabase } from '../_lib/web-data'
import { ProductDetailPanel } from './product-detail'
import { ProductFiltersForm } from './product-filters'
import { ProductTable } from './product-table'
import { parseProductView, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Products' }

async function ProductsSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseProductView(await searchParams)
  const { productListLimit, productHistoryLimit, productMatchLimit } = DEFAULTS.dashboard
  const data = readDatabase((tx) => ({
    list: loadProductList(tx, view.filters, productListLimit),
    open: view.productId === undefined ? null : loadProductDetail(tx, view.productId, productHistoryLimit),
    matches: view.productId === undefined ? null : loadMatchList(tx, { view: 'all', productId: view.productId, inForceOnly: true }, productMatchLimit),
  }))
  if (data === null) return <SetupNeeded />
  const { list, open, matches } = data
  if (list.collected === 0) {
    return (
      <EmptyState
        title="No products yet"
        description="Products appear here once a pipeline run has collected prices from a retailer."
        step="Collect"
      />
    )
  }
  return (
    <div className="flex flex-col gap-6">
      <ProductFiltersForm filters={view.filters} list={list} />
      {open === null || matches === null ? null : <ProductDetailPanel product={open} filters={view.filters} matches={matches} />}
      <p role="status" className="text-sm text-muted-foreground">
        {list.matching === list.rows.length
          ? `${list.matching} of ${list.collected} products`
          : `Showing the first ${list.rows.length} of ${list.matching} matching products. Narrow the filters to see the rest.`}
      </p>
      {list.rows.length === 0 ? (
        <p className="text-sm">No product matches these filters.</p>
      ) : (
        <ProductTable rows={list.rows} filters={view.filters} openProductId={open?.id} />
      )}
    </div>
  )
}

export default function ProductsPage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Products" description="Every product collected from both retailers, with its latest price and price history." />
      <Suspense fallback={<LoadingNote label="Loading products" />}>
        <ProductsSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
