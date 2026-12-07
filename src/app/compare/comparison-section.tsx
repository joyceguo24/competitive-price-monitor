import { Callout } from '@/components/ui/callout'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { OverviewGroup } from '@/core/compare/overview'
import type { CompareOverview, PriceSpread } from '@/db/queries/compare-overview'
import type { ComparisonList } from '@/db/queries/comparison-list'
import { Pagination } from '../_pricing/pagination'
import { RunLine } from '../_pricing/run-line'
import { SimulatedNote, simulatedShareText } from '../_pricing/simulated'
import { labelsFor } from '../_profiles/labels'
import { ComparisonTable } from './comparison-table'
import { ComparisonViews } from './comparison-views'
import { GapSpread } from './gap-spread'
import { GroupFilter } from './group-filter'
import { type GroupWords, groupWords } from './group-words'
import { KpiTiles } from './kpi-tiles'
import type { ComparedPage } from './load'
import { PriceSpreadPanel } from './price-spread'
import { compareHref, type CompareView } from './search-params'
import { type OverviewWords, SizeBarChart, SizeMatrix } from './size-overview'

/** What a compared run shows: the figures of each competitor, the overview by group, then the table. */

const US = 'Us'

function countText(list: ComparisonList): string {
  const noun = list.matching === 1 ? 'product' : 'products'
  return list.pageCount === 1 ? `${list.matching} ${noun}` : `${list.matching} ${noun}, ${list.rows.length} on this page`
}

type ListProps = Readonly<{
  list: ComparisonList
  shown: CompareView
  groups: readonly OverviewGroup[]
  present: ReadonlySet<string>
  words: GroupWords
  /** The profile's units in a pack: "cells". */
  units: string
}>

/** The table of a compared run: its groups, its lists, the count, the rows and the pages. */
function ComparisonListSection({ list, shown, groups, present, words, units }: ListProps) {
  return (
    <section aria-labelledby="comparison-heading" className="flex flex-col gap-4">
      <h2 id="comparison-heading" className="text-base font-semibold">
        Item-level price variance
      </h2>
      <GroupFilter shown={shown} groups={groups} present={present} words={words} />
      <ComparisonViews view={shown} counts={list.counts} />
      <p role="status" className="text-sm font-medium">
        {list.matching === 0 ? 'No product is in this list.' : countText(list)}
      </p>
      {list.rows.length === 0 ? null : (
        <ComparisonTable rows={list.rows} currentId={shown.rowId} spreadHrefOf={(row) => compareHref({ ...shown, rowId: row.id })} units={units} category={shown.category} />
      )}
      <Pagination label="Pages of the comparison" page={list.page} pageCount={list.pageCount} hrefOf={(page) => compareHref({ ...shown, page })} />
    </section>
  )
}

type OverviewProps = Readonly<{ overview: CompareOverview; names: Readonly<{ ours: string; theirs: string }>; shown: CompareView; spread: PriceSpread | null; words: OverviewWords }>

/** The run at a glance, after the reference screens: prices by group, the spread of the gaps, and one product's price spread. */
function Overview({ overview, names, shown, spread, words }: OverviewProps) {
  const closeHref = compareHref({ ...shown, rowId: undefined })
  return (
    <div className="flex flex-col gap-4">
      {overview.bySize.length === 0 ? null : (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SizeMatrix sizes={overview.bySize} names={names} view={shown} words={words} />
          <SizeBarChart sizes={overview.bySize} names={names} words={words} />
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
          <PriceSpreadPanel spread={spread} closeHref={closeHref} category={shown.category} />
        )}
      </div>
    </div>
  )
}

/** A compared run in full, worded by its category's profile: a cell and sizes for batteries, a bag and groups for trash bags. */
export function Comparison({ page }: Readonly<{ page: ComparedPage }>) {
  const { run, list, shown, overview, ours, spread, groups } = page
  const labels = labelsFor(run.profile)
  const words = groupWords(run.profile, run.categoryName)
  const overviewWords: OverviewWords = { unit: labels.unit, noun: words.noun, heading: words.heading, labelOf: (key) => groups.find((group) => group.key === key)?.label ?? key }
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
      {overview === null || theirs === undefined ? null : <Overview overview={overview} names={{ ours: ours ?? US, theirs }} shown={shown} spread={spread} words={overviewWords} />}
      {list.counts.all === 0 && shown.size === undefined ? (
        <Callout tone="info">
          <p>This run compared nothing: it had no product of ours to compare, or no competitor to compare with.</p>
        </Callout>
      ) : (
        <ComparisonListSection list={list} shown={shown} groups={groups} present={present} words={words} units={labels.units} />
      )}
    </div>
  )
}
