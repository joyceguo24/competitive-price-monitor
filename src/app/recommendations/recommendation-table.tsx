import { ArrowDown, ArrowDownWideNarrow, ArrowUp, ArrowUpDown, ArrowUpNarrowWide, Minus } from 'lucide-react'
import Link from 'next/link'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { numericClass, RowHeader, rowClass, TableFrame, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { RecommendationRow, RecommendationSort } from '@/db/queries/recommendation-list'
import { cn } from '@/lib/utils'
import { moneyText, percentText, signedMoneyText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { effectTone } from '../_pricing/tones'
import { packText } from '../compare/labels'
import { ACTION_LABELS, FLAG_LABELS, reasonText, STEP_LABELS } from './labels'
import { RECOMMENDATION_DETAIL_ID, recommendationsHref, type RecommendationsView } from './search-params'

/** The direction each order runs in, for assistive technology. The two by size put the largest first whatever its sign, which is neither up nor down. */
const SORT_DIRECTION: Readonly<Record<RecommendationSort, 'ascending' | 'other'>> = { effect: 'other', change: 'other', margin: 'ascending', title: 'ascending' }

export const ACTION_STYLES: Readonly<Record<RecommendationRow['action'], Readonly<{ tone: BadgeTone; icon: typeof ArrowDown }>>> = {
  decrease: { tone: 'info', icon: ArrowDown },
  increase: { tone: 'accent', icon: ArrowUp },
  hold: { tone: 'neutral', icon: Minus },
}

type HeadProps = Readonly<{ label: string; sort: RecommendationSort; view: RecommendationsView; isSimulated?: boolean; isNumeric?: boolean }>

/** A column heading that orders the table by its column. A figure that rests on made-up data says so under the heading. */
function SortableHead({ label, sort, view, isSimulated = false, isNumeric = false }: HeadProps) {
  const isCurrent = view.sort === sort
  const Icon = isCurrent ? (SORT_DIRECTION[sort] === 'ascending' ? ArrowUpNarrowWide : ArrowDownWideNarrow) : ArrowUpDown
  return (
    <Th scope="col" className={cn('whitespace-normal', isNumeric && 'text-right')} aria-sort={isCurrent ? SORT_DIRECTION[sort] : undefined}>
      <Link
        href={recommendationsHref({ ...view, sort, page: 1, openId: undefined })}
        scroll={false}
        className={cn('inline-flex items-center gap-1 rounded-sm text-navy-foreground/85 transition-colors hover:text-navy-foreground', isCurrent && 'font-bold text-navy-foreground underline underline-offset-4')}
      >
        {label}
        <Icon aria-hidden="true" className={cn('size-3.5 shrink-0', !isCurrent && 'opacity-50')} />
      </Link>
      {isSimulated ? <SimulatedBadge className={cn('mt-1 flex w-fit', isNumeric ? 'ml-auto' : 'ml-0')} /> : null}
    </Th>
  )
}

/**
 * The direction of a change, as on the reference screens: a green arrow up for
 * a rise, a red arrow down for a cut, a yellow bar for a hold. The words of the
 * Action column say the same, so the mark is not read out.
 */
const DIRECTION: Readonly<Record<RecommendationRow['action'], Readonly<{ icon: typeof ArrowDown; className: string }>>> = {
  increase: { icon: ArrowUp, className: 'text-success' },
  decrease: { icon: ArrowDown, className: 'text-danger' },
  hold: { icon: Minus, className: 'text-warm' },
}

/** Our current price, tinted by what the strategy does to it: green for a rise, blue for a cut, grey for a hold. */
const CURRENT_TINT: Readonly<Record<RecommendationRow['action'], string>> = {
  increase: 'bg-success-bg text-success-text',
  decrease: 'bg-us-soft text-us-soft-foreground',
  hold: 'bg-muted/70',
}

function Recommended({ row }: Readonly<{ row: RecommendationRow }>) {
  if (row.recommendedPriceCents === null) return <Td className={numericClass} />
  const change = row.currentPriceCents === null ? null : row.recommendedPriceCents - row.currentPriceCents
  const { icon: Icon, className } = DIRECTION[row.action]
  return (
    <Td className={cn(numericClass, 'font-semibold')}>
      <span className="inline-flex items-center gap-1.5">
        <Icon aria-hidden="true" strokeWidth={3} className={cn('size-4', className)} />
        {moneyText(row.recommendedPriceCents)}
      </span>
      {change === null || change === 0 ? null : <span className="block text-xs font-normal text-muted-foreground">{signedMoneyText(change)}</span>}
    </Td>
  )
}

function Action({ row }: Readonly<{ row: RecommendationRow }>) {
  const { tone, icon: Icon } = ACTION_STYLES[row.action]
  return (
    <Td className="min-w-40">
      <Badge tone={tone}>
        <Icon aria-hidden="true" />
        {ACTION_LABELS[row.action]}
      </Badge>
      <span className="mt-1 block text-xs text-muted-foreground">{reasonText(row.reasonCode, row.matchType)}</span>
    </Td>
  )
}

function Margin({ row }: Readonly<{ row: RecommendationRow }>) {
  // Without a cost there is no margin; with a cost but no usable price of ours there is none either, and the Action column says why.
  if (row.marginBeforeBps === null) return <Td className="text-xs text-muted-foreground">{row.unitCostCents === null ? 'No cost on file' : ''}</Td>
  return (
    <Td className={numericClass}>
      {percentText(row.marginBeforeBps)}
      {row.marginAfterBps === null || row.marginAfterBps === row.marginBeforeBps ? '' : ` → ${percentText(row.marginAfterBps)}`}
    </Td>
  )
}

/** Every constraint that changed the number, in the order applied, then what a reader should know. */
function Constraints({ row }: Readonly<{ row: RecommendationRow }>) {
  const { constraints } = row
  if (constraints === null) return <Td className="text-muted-foreground">Could not be read</Td>
  return (
    <Td className="min-w-44 text-xs">
      {constraints.steps.map((step) => (
        <span key={`${step.code}-${step.before_cents}`} className="block">
          {STEP_LABELS[step.code]}:{' '}
          <span className="whitespace-nowrap tabular-nums">
            {moneyText(step.before_cents)} → {moneyText(step.after_cents)}
          </span>
        </span>
      ))}
      {constraints.flags.length === 0 ? null : (
        <span className="mt-1 flex flex-wrap gap-1">
          {constraints.flags.map((flag) => (
            <Badge key={flag} tone="outline" size="sm" className="rounded-md whitespace-normal">
              {FLAG_LABELS[flag]}
            </Badge>
          ))}
        </span>
      )}
    </Td>
  )
}

function ProductCell({ row, view }: Readonly<{ row: RecommendationRow; view: RecommendationsView }>) {
  return (
    <RowHeader className="min-w-52">
      <Link
        href={`${recommendationsHref({ ...view, openId: row.id })}#${RECOMMENDATION_DETAIL_ID}`}
        scroll={false}
        title={row.product.title}
        className="line-clamp-2 font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
      >
        {row.product.title}
      </Link>
      {row.product.isSimulated ? <SimulatedBadge className="mt-1 ml-0" /> : null}
      <span className="mt-0.5 block text-xs text-muted-foreground">
        Item {row.product.externalId} · {packText(row.product.packCount)}
      </span>
    </RowHeader>
  )
}

type TableProps = Readonly<{ rows: readonly RecommendationRow[]; view: RecommendationsView; openId: number | undefined }>

export function RecommendationTable({ rows, view, openId }: TableProps) {
  return (
    <TableFrame scrollable>
      <table className={tableClass}>
        <caption className="sr-only">Recommended prices under the chosen strategy. A heading link orders the table by its column.</caption>
        <thead className={theadClass}>
          <tr>
            <SortableHead label="Product" sort="title" view={view} />
            <Th scope="col" className="text-right">
              Current
            </Th>
            <Th scope="col" className="min-w-24 text-right whitespace-normal">
              Competitor, for our pack
            </Th>
            <SortableHead label="Recommended" sort="change" view={view} isNumeric />
            <Th scope="col">Action</Th>
            <SortableHead label="Margin before and after" sort="margin" view={view} isSimulated isNumeric />
            <SortableHead label="Weekly margin" sort="effect" view={view} isSimulated isNumeric />
            <Th scope="col" className="whitespace-normal">
              Constraints applied
            </Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={rowClass} aria-current={row.id === openId ? 'true' : undefined}>
              <ProductCell row={row} view={view} />
              <Td className={cn(numericClass, row.currentPriceCents === null ? '' : CURRENT_TINT[row.action])}>{row.currentPriceCents === null ? '' : moneyText(row.currentPriceCents)}</Td>
              <Td className={numericClass}>{row.competitorEquivPriceCents === null ? '' : moneyText(row.competitorEquivPriceCents)}</Td>
              <Recommended row={row} />
              <Action row={row} />
              <Margin row={row} />
              <Td className={cn(numericClass, 'font-medium', row.estWeeklyMarginDeltaCents === null ? '' : effectTone(row.estWeeklyMarginDeltaCents))}>
                {row.estWeeklyMarginDeltaCents === null ? '' : signedMoneyText(row.estWeeklyMarginDeltaCents)}
              </Td>
              <Constraints row={row} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  )
}
