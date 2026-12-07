import type { ReactNode } from 'react'
import type { ComparisonFlag, ExclusionReason } from '@/core/compare/types'
import type { CompetitorFigures } from '@/db/queries/pricing-run'
import { indexText, percentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { IndexGauge, ShareBar, StackedBar, Swatch } from './kpi-visuals'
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

const CHEAPER = 'bg-success'
const PARITY = 'bg-muted-foreground/50'
const DEARER = 'bg-danger'

type TileProps = Readonly<{ title: string; value: string; visual: ReactNode; children: ReactNode }>

/** One figure: a cell of the strip, its name in small capitals over the number, as on the reference screens. */
function Tile({ title, value, visual, children }: TileProps) {
  return (
    <section aria-label={title} className="flex flex-col gap-2.5 border-r border-b px-4 pt-3 pb-4">
      <h3 className="text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase">{title}</h3>
      <p className="text-[2rem] leading-none tabular-nums">{value}</p>
      {visual}
      <div className="flex flex-col gap-1 text-xs text-muted-foreground [&_strong]:font-semibold [&_strong]:text-foreground">{children}</div>
    </section>
  )
}

function PriceIndexTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { population, same_item: sameItem } = figures
  return (
    <Tile title="Price index" value={index(population.price_index_bps)} visual={<IndexGauge bps={population.price_index_bps} />}>
      <p>100 is parity; below 100 we are cheaper. Our prices added up, against theirs for our pack sizes.</p>
      <p>
        Same item only: <strong>{index(sameItem.price_index_bps)}</strong> ({products(sameItem.products)})
      </p>
      <p>
        Weighted by weekly units: <strong>{index(population.weighted_price_index_bps)}</strong>
        <SimulatedBadge />
      </p>
      <p>
        Same item only, weighted: <strong>{index(sameItem.weighted_price_index_bps)}</strong>
        <SimulatedBadge />
      </p>
    </Tile>
  )
}

function CoverageTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  return (
    <Tile title="Coverage" value={percent(figures.coverage_bps)} visual={<ShareBar part={figures.population.products} whole={figures.in_scope_products} />}>
      <p>
        {figures.population.products} of {products(figures.in_scope_products)} of ours compared with the same product at {figures.retailerName}.
      </p>
      <p>
        Same item only: <strong>{products(figures.same_item.products)}</strong>
      </p>
      <p>
        Counting similar products too: <strong>{percent(figures.coverage_with_comparable_bps)}</strong> ({products(figures.with_comparable)})
      </p>
    </Tile>
  )
}

/** One part of a stacked bar: its colour, what it counts, and the count. */
function LegendRow({ swatch, label, value }: Readonly<{ swatch: string; label: string; value: string }>) {
  return (
    <li className="flex items-center justify-between gap-3">
      <span className="inline-flex items-center gap-1.5">
        <Swatch className={swatch} />
        {label}
      </span>
      <span className="font-semibold text-foreground tabular-nums">{value}</span>
    </li>
  )
}

function WinRateTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { population, same_item: sameItem } = figures
  const bar = [
    { key: 'cheaper', count: population.cheaper, className: CHEAPER },
    { key: 'parity', count: population.parity, className: PARITY },
    { key: 'pricier', count: population.pricier, className: DEARER },
  ]
  return (
    <Tile title="Win rate" value={percent(population.win_rate_bps)} visual={<StackedBar segments={bar} />}>
      <ul className="flex flex-col gap-1">
        <LegendRow swatch={CHEAPER} label="We are cheaper" value={String(population.cheaper)} />
        <LegendRow swatch={PARITY} label="At parity" value={`${population.parity} (${percent(population.parity_rate_bps)})`} />
        <LegendRow swatch={DEARER} label="We are dearer" value={String(population.pricier)} />
      </ul>
      <p>
        Same item only: {percent(sameItem.win_rate_bps)} cheaper ({sameItem.cheaper} of {sameItem.products}), at parity on {sameItem.parity}, dearer on {sameItem.pricier}.
      </p>
    </Tile>
  )
}

function MatchesTile({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const { match_types: types, match_statuses: statuses } = figures
  const bar = [
    { key: 'exact', count: types.exact, className: 'bg-primary' },
    { key: 'equivalent', count: types.equivalent, className: 'bg-primary/55' },
    { key: 'comparable', count: types.comparable, className: 'bg-primary/25' },
    { key: 'none', count: types.none, className: 'bg-muted-foreground/30' },
  ]
  return (
    <Tile title="Matches" value={String(types.exact + types.equivalent + types.comparable)} visual={<StackedBar segments={bar} />}>
      <p>
        Same item: {types.exact} · Another pack size: {types.equivalent} · Similar product: {types.comparable} · No accepted match: {types.none}
      </p>
      <p>
        Accepted without a person: {statuses.auto_accepted} · Approved by a person: {statuses.approved}
      </p>
    </Tile>
  )
}

/** Each reason with its count, largest first. Empty when there is nothing to list. */
function counted<K extends string>(counts: Readonly<Partial<Record<K, number>>>, label: (key: K) => string): readonly (readonly [string, number])[] {
  return (Object.entries(counts) as [K, number][])
    .filter(([, count]) => count > 0)
    .sort(([, left], [, right]) => right - left)
    .map(([key, count]) => [label(key), count] as const)
}

function Reasons({ title, items }: Readonly<{ title: string; items: readonly (readonly [string, number])[] }>) {
  if (items.length === 0) return null
  return (
    <div className="min-w-0 flex-1">
      <h3 className="mb-1 text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase">{title}</h3>
      <ul className="flex flex-col text-[0.8125rem]">
        {items.map(([label, count]) => (
          <li key={label} className="flex items-start justify-between gap-3 border-b border-dotted py-1 last:border-b-0">
            <span className="min-w-0">{label}</span>
            <span className="shrink-0 font-semibold tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Breakdown({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  const excluded = counted<ExclusionReason>(figures.excluded, exclusionText)
  const flagged = counted<ComparisonFlag>(figures.flags, (flag) => COMPARISON_FLAG_LABELS[flag])
  if (excluded.length === 0 && flagged.length === 0) return null
  return (
    <div className="flex flex-col gap-5 border-x border-b bg-card px-4 py-3 sm:flex-row sm:gap-10">
      <Reasons title="Not counted in the figures" items={excluded} />
      <Reasons title="Among the counted" items={flagged} />
    </div>
  )
}

export function KpiTiles({ figures }: Readonly<{ figures: CompetitorFigures }>) {
  return (
    <section aria-labelledby={`figures-${figures.retailer_id}`} className="flex flex-col gap-3">
      <h2 id={`figures-${figures.retailer_id}`} className="text-lg font-semibold">
        Against {figures.retailerName}
      </h2>
      <div>
        <div className="grid border-t border-l bg-card sm:grid-cols-2 xl:grid-cols-4">
          <PriceIndexTile figures={figures} />
          <WinRateTile figures={figures} />
          <CoverageTile figures={figures} />
          <MatchesTile figures={figures} />
        </div>
        <Breakdown figures={figures} />
      </div>
    </section>
  )
}
