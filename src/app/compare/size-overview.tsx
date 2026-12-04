import Link from 'next/link'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { numericClass, RowHeader, rowClass, TableFrame, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { SizeSummary } from '@/core/compare/overview'
import { cn } from '@/lib/utils'
import { indexText, moneyText } from '../_pricing/format'
import { shadePair } from './heat'
import { compareHref, type CompareView } from './search-params'

/**
 * Prices by battery size (after the "category-level price variance" and
 * "average price by category" panels of the reference screens): each size's
 * average price per cell, ours beside the competitor's, as a matrix and as
 * bars. A size leads to the table narrowed to it.
 */

type Names = Readonly<{ ours: string; theirs: string }>

const cellText = (cents: number): string => moneyText(cents)

/** The matrix: one row a size, the higher price of each pair in deep blue. */
export function SizeMatrix({ sizes, names, view }: Readonly<{ sizes: readonly SizeSummary[]; names: Names; view: CompareView }>) {
  return (
    <TableFrame>
      <table className={tableClass}>
        <caption className="px-4 pt-3 pb-2 text-left text-sm font-semibold sm:px-5">Price per cell, by size</caption>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Size</Th>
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
                    {size.group}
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

/** One size's two bars: ours in blue, theirs in grey, each with its price beside it. */
function SizeBars({ size, most, names }: Readonly<{ size: SizeSummary; most: number; names: Names }>) {
  return (
    <li className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 py-2">
      <span className="row-span-2 text-sm font-semibold">{size.group}</span>
      <span className="flex items-center gap-2">
        <span className="h-3 rounded-sm bg-us" style={{ width: widthOf(size.ourCellCents, most) }} />
        <span className="shrink-0 text-xs tabular-nums">
          <span className="sr-only">{names.ours}: </span>
          {cellText(size.ourCellCents)}
        </span>
      </span>
      <span className="flex items-center gap-2">
        <span className="h-3 rounded-sm bg-them" style={{ width: widthOf(size.theirCellCents, most) }} />
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          <span className="sr-only">{names.theirs}: </span>
          {cellText(size.theirCellCents)}
        </span>
      </span>
    </li>
  )
}

/** The bars: the average price per cell of each size, ours above theirs. */
export function SizeBarChart({ sizes, names }: Readonly<{ sizes: readonly SizeSummary[]; names: Names }>) {
  const most = Math.max(1, ...sizes.flatMap((size) => [size.ourCellCents, size.theirCellCents]))
  return (
    <Card as="section" aria-labelledby="size-bars-heading">
      <CardHeader
        titleId="size-bars-heading"
        title="Average price per cell"
        description={
          <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-us" />
              {names.ours}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-them" />
              {names.theirs}, for our pack sizes
            </span>
          </span>
        }
      />
      <CardContent className="py-2">
        <ul className="divide-y divide-border/60">
          {sizes.map((size) => (
            <SizeBars key={size.group} size={size} most={most} names={names} />
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
