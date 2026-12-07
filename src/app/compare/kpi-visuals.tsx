import { DEFAULTS } from '@/config/defaults'
import { positionOnScale, shareOf, splitShares } from '@/lib/ui/proportion'
import { cn } from '@/lib/utils'

/**
 * Small pictures of the Compare figures. Each is decorative: the figure it
 * draws is written out beside it, so a screen reader skips the picture.
 */

const PARITY_BPS = 10_000

/** Where the price index sits between cheaper (left) and dearer (right): a grey scale, parity ticked, the index a blue mark. */
export function IndexGauge({ bps }: Readonly<{ bps: number | null }>) {
  const scale = DEFAULTS.dashboard.priceIndexScaleBps
  const parity = positionOnScale(PARITY_BPS, scale)
  return (
    <div aria-hidden="true" className="flex flex-col gap-1">
      <div className="relative h-1.5 bg-border">
        <span className="absolute -top-1 h-3.5 w-px bg-foreground/60" style={{ left: `${parity}%` }} />
        {bps === null ? null : <span className="absolute -top-1.5 h-[1.125rem] w-1 -translate-x-1/2 bg-us" style={{ left: `${positionOnScale(bps, scale)}%` }} />}
      </div>
      <div className="flex justify-between text-[0.6875rem] text-muted-foreground">
        <span>Cheaper</span>
        <span>Parity</span>
        <span>Dearer</span>
      </div>
    </div>
  )
}

export type Segment = Readonly<{ key: string; count: number; className: string }>

/** A bar split into the shares of its parts, in order. */
export function StackedBar({ segments }: Readonly<{ segments: readonly Segment[] }>) {
  const shares = splitShares(segments.map((segment) => segment.count))
  return (
    <div aria-hidden="true" className="flex h-2 w-full gap-px overflow-hidden bg-border">
      {segments.map((segment, position) => (shares[position] === 0 ? null : <span key={segment.key} className={cn('h-full', segment.className)} style={{ width: `${shares[position]}%` }} />))}
    </div>
  )
}

/** A bar filled to the share of a whole. */
export function ShareBar({ part, whole }: Readonly<{ part: number; whole: number }>) {
  return (
    <div aria-hidden="true" className="h-2 w-full overflow-hidden bg-border">
      <span className="block h-full bg-us" style={{ width: `${shareOf(part, whole)}%` }} />
    </div>
  )
}

/** A small square of colour that ties a line of text to its part of a bar, as in a chart's key. */
export function Swatch({ className }: Readonly<{ className: string }>) {
  return <span aria-hidden="true" className={cn('inline-block size-2.5 shrink-0', className)} />
}
