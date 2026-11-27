import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { loadComparisonList, type ComparisonList } from '@/db/queries/comparison-list'
import { loadPricingRun, type PricingRun } from '@/db/queries/pricing-run'
import { readDatabase } from '../_lib/web-data'
import { Pagination } from '../_pricing/pagination'
import { RunLine } from '../_pricing/run-line'
import { SimulatedNote, simulatedShareText } from '../_pricing/simulated'
import { ComparisonTable } from './comparison-table'
import { ComparisonViews } from './comparison-views'
import { KpiTiles } from './kpi-tiles'
import { compareHref, parseCompareView, type CompareView, type RawSearchParams } from './search-params'

export const metadata: Metadata = { title: 'Compare' }

function countText(list: ComparisonList): string {
  const noun = list.matching === 1 ? 'product' : 'products'
  return list.pageCount === 1 ? `${list.matching} ${noun}` : `${list.matching} ${noun}, ${list.rows.length} on this page`
}

/** What a compared run shows: the figures of each competitor, then the table. */
function Comparison({ run, list, view }: Readonly<{ run: PricingRun; list: ComparisonList; view: CompareView }>) {
  const shown: CompareView = { ...view, runId: view.runId === undefined ? undefined : run.id, page: list.page }
  // One row a product a competitor: the first competitor's count is the count of our products.
  const ours = run.competitors[0]?.in_scope_products ?? run.simulatedProducts
  return (
    <div className="flex flex-col gap-6">
      <RunLine run={run} />
      {run.simulatedProducts > 0 ? (
        <SimulatedNote>
          Our prices here are made up for development: {simulatedShareText(run.simulatedProducts, ours)} products of ours in this comparison are marked Simulated. Every figure and gap
          on this page shows how the comparison behaves and says nothing about real prices. Weekly units are simulated for every product.
        </SimulatedNote>
      ) : (
        <SimulatedNote>Weekly units are simulated, so the weighted price index is illustrative.</SimulatedNote>
      )}
      {run.competitors.map((figures) => (
        <KpiTiles key={figures.retailer_id} figures={figures} />
      ))}
      {list.counts.all === 0 ? (
        <p className="text-sm">This run compared nothing: it had no product of ours to compare, or no competitor to compare with.</p>
      ) : (
        <>
          <ComparisonViews view={shown} counts={list.counts} />
          <p role="status" className="text-sm text-muted-foreground">
            {list.matching === 0 ? 'No product is in this list.' : countText(list)}
          </p>
          {list.rows.length === 0 ? null : <ComparisonTable rows={list.rows} />}
          <Pagination label="Pages of the comparison" page={list.page} pageCount={list.pageCount} hrefOf={(page) => compareHref({ ...shown, page })} />
        </>
      )}
    </div>
  )
}

async function CompareSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseCompareView(await searchParams)
  const data = readDatabase((tx) => {
    const run = loadPricingRun(tx, view.runId)
    if (run === null) return { run: null, list: null }
    return { run, list: loadComparisonList(tx, { runId: run.id, view: view.view, sort: view.sort, page: view.page }, DEFAULTS.dashboard.comparisonPageSize) }
  })
  if (data === null) return <SetupNeeded />
  if (data.run === null) {
    return (
      <div className="flex flex-col gap-4">
        {view.runId === undefined ? null : (
          <p className="text-sm">
            Run {view.runId} has not been compared.{' '}
            <Link href={compareHref({})} className="underline underline-offset-4">
              Show the newest compared run
            </Link>
          </p>
        )}
        <EmptyState title="No comparisons yet" description="Price gaps appear here once a run has compared matched products." step="Compare" />
      </div>
    )
  }
  return <Comparison run={data.run} list={data.list} view={view} />
}

export default function ComparePage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Compare" description="Our price against the competitor's equivalent price for every matched product." />
      <Suspense fallback={<LoadingNote label="Loading the comparison" />}>
        <CompareSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
