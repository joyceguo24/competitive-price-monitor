import Link from 'next/link'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { numericClass, RowHeader, rowClass, TableFrame, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { SizeSummary } from '@/core/compare/overview'
import { cn } from '@/lib/utils'
import { indexText, moneyText } from '../_pricing/format'
import { shadePair } from './heat'
import { compareHref, type CompareView } from './search-params'

/**
 * Prices by group, a battery size or another profile's group (after the
 * "category-level price variance" and "average price by category" panels of
 * the reference screens): each group's average price per unit (a cell, a
 * bag), ours beside the competitor's, as a matrix and as bars. A group leads
 * to the table narrowed to it.
 */

type Names = Readonly<{ ours: string; theirs: string }>

/** The words of the overview: the profile's unit, what a group is called, and each group's name by its key. */
export type OverviewWords = Readonly<{ unit: string; noun: string; heading: string; labelOf: (key: string) => string }>

const cellText = (cents: number): string => moneyText(cents)

type MatrixProps = Readonly<{ sizes: readonly SizeSummary[]; names: Names; view: CompareView; words: OverviewWords }>

/** The matrix: one row a group, the higher price of each pair in deep blue. */
export function SizeMatrix({ sizes, names, view, words }: MatrixProps) {
  return (
    <TableFrame>
      <table className={tableClass}>
        <caption className="px-4 pt-3.5 pb-3 text-left text-[0.9375rem] font-semibold">{`Price per ${words.unit}, by ${words.noun}`}</caption>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">{words.heading}</Th>
            <Th scope="col" className="text-right">
              {names.ours}
            </Th>
            <Th scope="col" className="text-right">
              {names.theirs}
            </Th>
            <Th scope="col" className="text-right" title="Our prices added up, as a share of theirs for our pack sizes">
              Index
            </Th>
            <Th scope="col" className="text-right">
              Products
            </Th>
          </tr>
        </thead>
        <tbody>
          {sizes.map((size) => {
            const shade = shadePair(size.ourCellCents, size.theirCellCents)
            const isCurrent = view.size === size.group
            return (
              <tr key={size.group} className={rowClass} aria-current={isCurrent || undefined}>
                <RowHeader>
                  <Link href={compareHref({ ...view, size: isCurrent ? undefined : size.group, page: 1, rowId: undefined })} className="font-medium underline-offset-4 hover:underline">
                    {words.labelOf(size.group)}
                  </Link>
                </RowHeader>
                <Td className={cn(numericClass, shade.left)}>{cellText(size.ourCellCents)}</Td>
                <Td className={cn(numericClass, shade.right)}>{cellText(size.theirCellCents)}</Td>
                <Td className={cn(numericClass, 'font-medium')}>{indexText(size.indexBps)}</Td>
                <Td className={cn(numericClass, 'text-muted-foreground')}>{size.products}</Td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </TableFrame>
  )
}

const widthOf = (cents: number, most: number): string => `${Math.max(2, Math.round((cents / most) * 100))}%`

/** One group's two bars: ours in blue, theirs in grey, each with its price beside it. */
function SizeBars({ size, most, names, label }: Readonly<{ size: SizeSummary; most: number; names: Names; label: string }>) {
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 py-2">
      <span className="row-span-2 text-sm font-semibold">{label}</span>
      <span className="flex items-center gap-2">
        <span className="h-3 bg-us" style={{ width: widthOf(size.ourCellCents, most) }} />
        <span className="shrink-0 text-xs tabular-nums">
          <span className="sr-only">{names.ours}: </span>
          {cellText(size.ourCellCents)}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <span className="h-3 bg-them" style={{ width: widthOf(size.theirCellCents, most) }} />
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          <span className="sr-only">{names.theirs}: </span>
          {cellText(size.theirCellCents)}
        </span>
      </span>
    </li>
  )
}

/** The bars: the average price per unit of each group, ours above theirs. */
export function SizeBarChart({ sizes, names, words }: Readonly<{ sizes: readonly SizeSummary[]; names: Names; words: OverviewWords }>) {
  const most = Math.max(1, ...sizes.flatMap((size) => [size.ourCellCents, size.theirCellCents]))
  return (
    <Card as="section" aria-labelledby="size-bars-heading">
      <CardHeader
        titleId="size-bars-heading"
        title={`Average price per ${words.unit}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 bg-us" />
              {names.ours}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 bg-them" />
              {names.theirs}, for our pack sizes
            </span>
          </span>
        }
      />
      <CardContent className="py-2">
        <ul className="divide-y divide-border/60">
          {sizes.map((size) => (
            <SizeBars key={size.group} size={size} most={most} names={names} label={words.labelOf(size.group)} />
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
