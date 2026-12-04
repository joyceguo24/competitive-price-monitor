import type { Metadata } from 'next'
import Link from 'next/link'
import { connection } from 'next/server'
import { Suspense } from 'react'
import { EmptyState } from '@/components/empty-state'
import { PageHeader } from '@/components/page-header'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Callout } from '@/components/ui/callout'
import { LinkTabs } from '@/components/ui/link-tabs'
import { LoadingNote, SetupNeeded } from '@/components/setup-needed'
import { DEFAULTS } from '@/config/defaults'
import { SIZE_GROUPS, sizesOf } from '@/core/compare/overview'
import { type CompareOverview, loadCompareOverview, loadPriceSpread, ourRetailerName, type PriceSpread } from '@/db/queries/compare-overview'
import { loadComparisonList, type ComparisonList } from '@/db/queries/comparison-list'
import { loadPricingRun, type PricingRun } from '@/db/queries/pricing-run'
import { readDatabase } from '../_lib/web-data'
import { Pagination } from '../_pricing/pagination'
import { RunLine } from '../_pricing/run-line'
import { SimulatedNote, simulatedShareText } from '../_pricing/simulated'
import { ComparisonTable } from './comparison-table'
import { ComparisonViews } from './comparison-views'
import { GapSpread } from './gap-spread'
import { KpiTiles } from './kpi-tiles'
import { PriceSpreadPanel } from './price-spread'
import { compareHref, parseCompareView, type CompareView, type RawSearchParams } from './search-params'
import { SizeBarChart, SizeMatrix } from './size-overview'

export const metadata: Metadata = { title: 'Compare' }

const US = 'Us'

function countText(list: ComparisonList): string {
  const noun = list.matching === 1 ? 'product' : 'products'
  return list.pageCount === 1 ? `${list.matching} ${noun}` : `${list.matching} ${noun}, ${list.rows.length} on this page`
}

/** The size groups as links: one narrows the table to that size, as the reference screens' category filter does. */
function SizeFilter({ shown, present }: Readonly<{ shown: CompareView; present: ReadonlySet<string> }>) {
  const groups = SIZE_GROUPS.filter((group) => present.has(group) || shown.size === group)
  const items = [
    { key: 'all', href: compareHref({ ...shown, size: undefined, page: 1, rowId: undefined }), label: 'All sizes', isCurrent: shown.size === undefined },
    ...groups.map((group) => ({ key: group, href: compareHref({ ...shown, size: group, page: 1, rowId: undefined }), label: group, isCurrent: shown.size === group })),
  ]
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="text-[0.6875rem] font-semibold tracking-wider text-muted-foreground uppercase">
        Size
      </span>
      <LinkTabs label="Battery sizes" items={items} currentValue="true" variant="pills" />
    </div>
  )
}

/** The table of a compared run: its lists, the count, the rows and the pages. */
function ComparisonList({ list, shown, present }: Readonly<{ list: ComparisonList; shown: CompareView; present: ReadonlySet<string> }>) {
  return (
    <section aria-labelledby="comparison-heading" className="flex flex-col gap-4">
      <h2 id="comparison-heading" className="text-base font-semibold">
        Item-level price variance
      </h2>
      <SizeFilter shown={shown} present={present} />
      <ComparisonViews view={shown} counts={list.counts} />
      <p role="status" className="text-sm font-medium">
        {list.matching === 0 ? 'No product is in this list.' : countText(list)}
      </p>
      {list.rows.length === 0 ? null : <ComparisonTable rows={list.rows} currentId={shown.rowId} spreadHrefOf={(row) => compareHref({ ...shown, rowId: row.id })} />}
      <Pagination label="Pages of the comparison" page={list.page} pageCount={list.pageCount} hrefOf={(page) => compareHref({ ...shown, page })} />
    </section>
  )
}

type OverviewProps = Readonly<{ overview: CompareOverview; names: Readonly<{ ours: string; theirs: string }>; shown: CompareView; spread: PriceSpread | null }>

/** The run at a glance, after the reference screens: prices by size, the spread of the gaps, and one product's price spread. */
function Overview({ overview, names, shown, spread }: OverviewProps) {
  const closeHref = compareHref({ ...shown, rowId: undefined })
  return (
    <div className="flex flex-col gap-4">
      {overview.bySize.length === 0 ? null : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SizeMatrix sizes={overview.bySize} names={names} view={shown} />
          <SizeBarChart sizes={overview.bySize} names={names} />
        </div>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        <GapSpread bins={overview.histogram} counted={overview.counted} />
        {spread === null ? (
          <Card as="section" aria-labelledby="spread-hint-heading">
            <CardHeader titleId="spread-hint-heading" title="Price spread" />
            <CardContent className="text-sm text-muted-foreground">
              Choose &ldquo;Price spread&rdquo; beside a product in the table to see it beside every product of the competitor it was matched with, each priced for our pack size.
            </CardContent>
          </Card>
        ) : (
          <PriceSpreadPanel spread={spread} closeHref={closeHref} />
        )}
      </div>
    </div>
  )
}

type ComparisonProps = Readonly<{ run: PricingRun; list: ComparisonList; view: CompareView; overview: CompareOverview | null; ours: string | null; spread: PriceSpread | null }>

/** What a compared run shows: the figures of each competitor, the overview, then the table. */
function Comparison({ run, list, view, overview, ours, spread }: ComparisonProps) {
  const shown: CompareView = { ...view, runId: view.runId === undefined ? undefined : run.id, page: list.page }
  // One row a product a competitor: the first competitor's count is the count of our products.
  const ourCount = run.competitors[0]?.in_scope_products ?? run.simulatedProducts
  const theirs = run.competitors[0]?.retailerName
  const present = new Set(overview?.bySize.map((size) => size.group) ?? [])
  return (
    <div className="flex flex-col gap-6">
      <RunLine run={run} />
      {run.simulatedProducts > 0 ? (
        <SimulatedNote>
          Our prices here are made up for development: {simulatedShareText(run.simulatedProducts, ourCount)} products of ours in this comparison are marked Simulated. Every figure and gap on this page shows how the comparison
          behaves and says nothing about real prices. Weekly units are simulated for every product.
        </SimulatedNote>
      ) : (
        <SimulatedNote>Weekly units are simulated, so the weighted price index is illustrative.</SimulatedNote>
      )}
      {run.competitors.map((figures) => (
        <KpiTiles key={figures.retailer_id} figures={figures} />
      ))}
      {overview === null || theirs === undefined ? null : <Overview overview={overview} names={{ ours: ours ?? US, theirs }} shown={shown} spread={spread} />}
      {list.counts.all === 0 && view.size === undefined ? (
        <Callout tone="info">
          <p>This run compared nothing: it had no product of ours to compare, or no competitor to compare with.</p>
        </Callout>
      ) : (
        <ComparisonList list={list} shown={shown} present={present} />
      )}
    </div>
  )
}

async function CompareSection({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  await connection()
  const view = parseCompareView(await searchParams)
  const data = readDatabase((tx) => {
    const run = loadPricingRun(tx, view.runId)
    if (run === null) return { run: null, list: null, overview: null, ours: null, spread: null }
    const competitorId = run.competitors[0]?.retailer_id
    const filters = { runId: run.id, view: view.view, sort: view.sort, page: view.page, ...(view.size === undefined ? {} : { sizes: sizesOf(view.size) }) }
    return {
      run,
      list: loadComparisonList(tx, filters, DEFAULTS.dashboard.comparisonPageSize),
      overview: competitorId === undefined ? null : loadCompareOverview(tx, run.id, competitorId, DEFAULTS.dashboard.gapHistogram),
      ours: ourRetailerName(tx),
      spread: view.rowId === undefined ? null : loadPriceSpread(tx, run.id, view.rowId, run.finishedAt ?? run.asOf),
    }
  })
  if (data === null) return <SetupNeeded />
  if (data.run === null) {
    return (
      <div className="flex flex-col gap-4">
        {view.runId === undefined ? null : (
          <Callout tone="warning">
            <p>
              Run {view.runId} has not been compared. <Link href={compareHref({})}>Show the newest compared run</Link>
            </p>
          </Callout>
        )}
        <EmptyState title="No comparisons yet" description="Price gaps appear here once a run has compared matched products." step="Compare" />
      </div>
    )
  }
  return <Comparison run={data.run} list={data.list} view={view} overview={data.overview} ours={data.ours} spread={data.spread} />
}

export default function ComparePage({ searchParams }: Readonly<{ searchParams: Promise<RawSearchParams> }>) {
  return (
    <>
      <PageHeader title="Compare" description="Our price against the competitor's equivalent price for every matched product: by size, as a spread, and item by item." />
      <Suspense fallback={<LoadingNote label="Loading the comparison…" />}>
        <CompareSection searchParams={searchParams} />
      </Suspense>
    </>
  )
}
