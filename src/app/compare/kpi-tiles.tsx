import type { ReactNode } from 'react'
import type { ComparisonFlag, ExclusionReason } from '@/core/compare/types'
import type { CompetitorFigures } from '@/db/queries/pricing-run'
import { indexText, percentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { COMPARISON_FLAG_LABELS, exclusionText } from './labels'

/**
 * The figures of one competitor (design doc 9.4). Beside each figure stands
 * the same figure for same-item matches alone: a larger pack costs less a
 * cell, so a comparison with another pack size carries that difference.
 */

const NONE = 'Not available'
const index = (bps: number | null): string => (bps === null ? NONE : indexText(bps))
const percent = (bps: number | null): string => (bps === null ? NONE : percentText(bps))
const products = (count: number): string => (count === 1 ? '1 product' : `${count} products`)

function Tile({ title, value, children }: Readonly<{ title: string; value: string; children: ReactNode }>) {
  return (
    <section aria-label={title} className="rounded-lg border p-4">
      <h3 className="text-sm text-muted-foreground">{title}</h3>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <div className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">{children}</div>
    </section>
  )
}

function PriceIndexTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { population, same_item: sameItem } = figures
  return (
    <Tile title="Price index" value={index(population.price_index_bps)}>
      <p>100 is parity; below 100 we are cheaper. Our prices added up, against theirs for our pack sizes.</p>
      <p>
        Same item only: {index(sameItem.price_index_bps)} ({products(sameItem.products)})
      </p>
      <p>
        Weighted by weekly units: {index(population.weighted_price_index_bps)}
        <SimulatedBadge />
      </p>
      <p>
        Same item only, weighted: {index(sameItem.weighted_price_index_bps)}
        <SimulatedBadge />
      </p>
    </Tile>
  )
}

function CoverageTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  return (
    <Tile title="Coverage" value={percent(figures.coverage_bps)}>
      <p>
        {figures.population.products} of {products(figures.in_scope_products)} of ours compared with the same product at {figures.retailerName}.
      </p>
      <p>Same item only: {products(figures.same_item.products)}</p>
      <p>
        Counting similar products too: {percent(figures.coverage_with_comparable_bps)} ({products(figures.with_comparable)})
      </p>
    </Tile>
  )
}

function WinRateTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { population, same_item: sameItem } = figures
  return (
    <Tile title="Win rate" value={percent(population.win_rate_bps)}>
      <p>
        Cheaper on {population.cheaper}, at parity on {population.parity} ({percent(population.parity_rate_bps)}), dearer on {population.pricier}.
      </p>
      <p>
        Same item only: {percent(sameItem.win_rate_bps)} cheaper ({sameItem.cheaper} of {sameItem.products}), at parity on {sameItem.parity}, dearer on {sameItem.pricier}.
      </p>
    </Tile>
  )
}

function MatchesTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { match_types: types, match_statuses: statuses } = figures
  return (
    <Tile title="Matches" value={String(types.exact + types.equivalent + types.comparable)}>
      <p>
        Same item: {types.exact} · Another pack size: {types.equivalent} · Similar product: {types.comparable} · No accepted match: {types.none}
      </p>
      <p>
        Accepted without a person: {statuses.auto_accepted} · Approved by a person: {statuses.approved}
      </p>
    </Tile>
  )
}

/** "Label (3) · Label (1)", largest count first. Empty when there is nothing to list. */
function countedList<K extends string>(counts: Readonly<Partial<Record<K, number>>>, label: (key: K) => string): string {
  return (Object.entries(counts) as [K, number][])
    .filter(([, count]) => count > 0)
    .sort(([, left], [, right]) => right - left)
    .map(([key, count]) => `${label(key)} (${count})`)
    .join(' · ')
}

function Breakdown({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const excluded = countedList<ExclusionReason>(figures.excluded, exclusionText)
  const flagged = countedList<ComparisonFlag>(figures.flags, (flag) => COMPARISON_FLAG_LABELS[flag])
  if (excluded === '' && flagged === '') return null
  return (
    <div className="flex flex-col gap-1 text-sm text-muted-foreground">
      {excluded === '' ? null : <p>Not counted: {excluded}</p>}
      {flagged === '' ? null : <p>Among the counted: {flagged}</p>}
    </div>
  )
}

export function KpiTiles({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  return (
    <section aria-labelledby={`figures-${figures.retailer_id}`} className="flex flex-col gap-3">
      <h2 id={`figures-${figures.retailer_id}`} className="text-base font-medium">
        Against {figures.retailerName}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <PriceIndexTile figures={figures} />
        <CoverageTile figures={figures} />
        <WinRateTile figures={figures} />
        <MatchesTile figures={figures} />
      </div>
      <Breakdown figures={figures} />
    </section>
  )
}
