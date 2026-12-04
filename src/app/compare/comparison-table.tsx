import { ArrowDown, ArrowUp, ChartBarBig, Equal, Minus } from 'lucide-react'
import Link from 'next/link'
import { Badge, type BadgeTone } from '@/components/ui/badge'
import { numericClass, RowHeader, rowClass, TableFrame, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { ComparisonRow } from '@/db/queries/comparison-list'
import { cn } from '@/lib/utils'
import { moneyText, signedMoneyText, signedPercentText } from '../_pricing/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { MATCH_TYPE_LABELS } from '../matches/labels'
import { matchesHref } from '../matches/search-params'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { shadePair } from './heat'
import { COMPARISON_FLAG_LABELS, exclusionText, packText, POSITION_LABELS } from './labels'
import { PRICE_SPREAD_ID } from './price-spread'

/** A product's panel on the Products page, in the category shown here. */
const productHref = (productId: number, category: string | undefined): string => `${productsHref({ category }, productId)}#${PRODUCT_DETAIL_ID}`
const TITLE = 'line-clamp-2 font-medium text-foreground underline-offset-4 hover:underline'
const META = 'mt-0.5 block text-xs text-muted-foreground'

const POSITIONS: Readonly<Record<ComparisonRow['position'], Readonly<{ tone: BadgeTone; icon: typeof ArrowUp; gap: string }>>> = {
  cheaper: { tone: 'success', icon: ArrowDown, gap: 'text-success-text' },
  parity: { tone: 'neutral', icon: Equal, gap: 'text-foreground' },
  pricier: { tone: 'danger', icon: ArrowUp, gap: 'text-danger-text' },
  not_comparable: { tone: 'neutral', icon: Minus, gap: 'text-muted-foreground' },
}

/** The category's slug for the links to other pages; undefined for the default category. */
type InCategory = Readonly<{ category: string | undefined }>

function OurProduct({ row, spreadHref, category }: Readonly<{ row: ComparisonRow; spreadHref: string | null }> & InCategory) {
  return (
    <RowHeader className="min-w-56">
      <Link href={productHref(row.product.id, category)} className={TITLE} title={row.product.title}>
        {row.product.title}
      </Link>
      {row.product.isSimulated ? <SimulatedBadge className="ml-0 mt-1" /> : null}
      <span className={META}>
        Item {row.product.externalId} · {packText(row.product.packCount)}
        {spreadHref === null ? null : (
          <Link href={spreadHref} className="ml-2 inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline">
            <ChartBarBig aria-hidden="true" className="size-3.5" />
            Price spread
            <span className="sr-only"> of {row.product.title}</span>
          </Link>
        )}
      </span>
    </RowHeader>
  )
}

function TheirProduct({ row, category }: Readonly<{ row: ComparisonRow }> & InCategory) {
  if (row.match === null) return <Td className="text-muted-foreground">None</Td>
  return (
    <Td className="min-w-56">
      {row.target === null ? (
        <span className="text-muted-foreground">The matched product is no longer on file</span>
      ) : (
        <Link href={productHref(row.target.id, category)} className={cn(TITLE, 'font-normal')} title={row.target.title}>
          {row.target.title}
        </Link>
      )}
      <span className={META}>
        {row.target === null ? '' : `${packText(row.target.packCount)} · `}
        <Link href={matchesHref({ view: 'all', matchId: row.match.id, category })} className="font-medium text-primary underline-offset-4 hover:underline">
          {row.match.type === null ? 'Match' : MATCH_TYPE_LABELS[row.match.type]}
        </Link>
      </span>
    </Td>
  )
}

function TheirPrice({ row }: Readonly<{ row: ComparisonRow }>) {
  const regular = row.details?.competitor_regular_price_cents ?? null
  return (
    <Td className={numericClass}>
      {row.competitorPriceCents === null ? '' : moneyText(row.competitorPriceCents)}
      {regular === null ? null : <span className="block text-xs text-muted-foreground line-through decoration-muted-foreground/50">was {moneyText(regular)}</span>}
    </Td>
  )
}

function Gap({ row }: Readonly<{ row: ComparisonRow }>) {
  if (row.gapCents === null || row.gapBps === null) return <Td className={numericClass} />
  // A row shown but not counted keeps a quiet colour: its gap is not a finding.
  const colour = row.exclusionReason === null ? POSITIONS[row.position].gap : 'text-muted-foreground'
  return (
    <Td className={cn(numericClass, 'font-medium', colour)}>
      {signedMoneyText(row.gapCents)}
      <span className="block text-xs font-normal">{signedPercentText(row.gapBps)}</span>
    </Td>
  )
}

/** Where we stand for a counted row; why the row is not counted otherwise. */
function Standing({ row }: Readonly<{ row: ComparisonRow }>) {
  const flags = row.details?.flags ?? []
  const position = POSITIONS[row.position]
  const Icon = position.icon
  return (
    <Td className="min-w-44">
      {row.exclusionReason === null ? (
        <Badge tone={position.tone}>
          <Icon aria-hidden="true" />
          {POSITION_LABELS[row.position]}
        </Badge>
      ) : (
        <span className="text-xs text-muted-foreground">{exclusionText(row.exclusionReason)}</span>
      )}
      {flags.length === 0 ? null : (
        <span className="mt-1.5 flex flex-wrap gap-1">
          {flags.map((flag) => (
            <Badge key={flag} tone="outline" size="sm">
              {COMPARISON_FLAG_LABELS[flag]}
            </Badge>
          ))}
        </span>
      )}
    </Td>
  )
}

type TableProps = Readonly<{
  rows: readonly ComparisonRow[]
  /** The comparison whose price spread is open, outlined in the table. */
  currentId?: number
  /** Where a row's price spread is drawn; left out, rows offer none. */
  spreadHrefOf?: (row: ComparisonRow) => string
  /** The profile's units in a pack: "cells", "bags". */
  units: string
}> &
  InCategory

/**
 * Every product of the run, our price beside the competitor's for our pack
 * size. In a counted row the higher of those two prices is shaded deep blue
 * and the lower pale blue, as in the reference screens' price matrix.
 */
export function ComparisonTable({ rows, currentId, spreadHrefOf, units, category }: TableProps) {
  return (
    <TableFrame scrollable>
      <table className={tableClass}>
        <caption className="sr-only">Our products against the competitor&apos;s price for the same pack size</caption>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Our product</Th>
            <Th scope="col">Their product</Th>
            <Th scope="col" className="text-right">
              Our price
            </Th>
            <Th scope="col" className="text-right">
              Their price
            </Th>
            <Th scope="col" className="text-right" title={`The competitor's price worked out for the number of ${units} in our pack`}>
              Theirs for our pack
            </Th>
            <Th scope="col" className="text-right">
              Gap
            </Th>
            <Th scope="col">Standing</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const shade = row.exclusionReason === null ? shadePair(row.selfPriceCents, row.competitorEquivPriceCents) : shadePair(null, null)
            const hasSpread = spreadHrefOf !== undefined && row.match !== null
            return (
              <tr key={row.id} className={cn(rowClass, 'aria-[current=true]:outline-2 aria-[current=true]:-outline-offset-2 aria-[current=true]:outline-us')} aria-current={row.id === currentId || undefined}>
                <OurProduct row={row} spreadHref={hasSpread ? `${spreadHrefOf(row)}#${PRICE_SPREAD_ID}` : null} category={category} />
                <TheirProduct row={row} category={category} />
                <Td className={cn(numericClass, shade.left)}>{row.selfPriceCents === null ? '' : moneyText(row.selfPriceCents)}</Td>
                <TheirPrice row={row} />
                <Td className={cn(numericClass, 'font-medium', shade.right)}>{row.competitorEquivPriceCents === null ? '' : moneyText(row.competitorEquivPriceCents)}</Td>
                <Gap row={row} />
                <Standing row={row} />
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableFrame>
  )
}
