import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { HistogramBin } from '@/core/compare/overview'
import { cn } from '@/lib/utils'
import { binLabel } from './gap-labels'

/**
 * How the gaps spread (after the "store count by RPI" panel of the reference
 * screens): how many products sit at each distance from the competitor's
 * price, cheaper to the left of the line, dearer to the right.
 */

const PERCENT = 100

/** Where a bin lies: wholly cheaper than the competitor, wholly dearer, or neither. */
const sideOf = (bin: HistogramBin): 'cheaper' | 'dearer' => ((bin.toBps ?? Number.POSITIVE_INFINITY) <= 0 ? 'cheaper' : 'dearer')

export function GapSpread({ bins, counted }: Readonly<{ bins: readonly HistogramBin[]; counted: number }>) {
  const most = Math.max(1, ...bins.map((bin) => bin.count))
  return (
    <Card as="section" aria-labelledby="gap-spread-heading">
      <CardHeader
        titleId="gap-spread-heading"
        title="Where our prices sit"
        description={`How many of the ${counted} compared products sit at each distance from the competitor's price. Left of the line we are cheaper.`}
      />
      <CardContent>
        <ol className="flex h-44 items-end gap-1" aria-label="Products by gap">
          {bins.map((bin) => {
            const side = sideOf(bin)
            const isParityEdge = bin.fromBps === 0
            return (
              <li key={binLabel(bin)} className={cn('relative flex h-full min-w-0 flex-1 flex-col justify-end', isParityEdge && 'border-l-2 border-dashed border-foreground/40 pl-0.5')}>
                <span className="mb-1 text-center text-[0.6875rem] font-medium tabular-nums">{bin.count === 0 ? '' : bin.count}</span>
                <span
                  className={cn('w-full rounded-t-sm', side === 'cheaper' ? 'bg-us' : 'bg-them', bin.count === 0 && 'bg-transparent')}
                  style={{ height: `${Math.round((bin.count / most) * PERCENT)}%` }}
                />
                <span className="sr-only">
                  {binLabel(bin)}: {bin.count} {bin.count === 1 ? 'product' : 'products'}
                </span>
              </li>
            )
          })}
        </ol>
        <div aria-hidden="true" className="mt-2 flex justify-between text-[0.6875rem] text-muted-foreground">
          <span>{binLabel(bins[0] ?? { fromBps: null, toBps: 0, count: 0 })}</span>
          <span>Parity</span>
          <span>{binLabel(bins.at(-1) ?? { fromBps: 0, toBps: null, count: 0 })}</span>
        </div>
      </CardContent>
    </Card>
  )
}
