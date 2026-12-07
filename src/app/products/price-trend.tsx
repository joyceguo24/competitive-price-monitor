import type { ProductDetail } from '@/db/queries/product-list'
import { formatDate } from '@/lib/format'
import { moneyText } from './labels'

/**
 * The product's price over its recent readings, as a line (after the price
 * trend of the reference screens). It repeats the table beneath it, which
 * stays the place to read each price, so the picture carries one summary
 * line for assistive technology and no more.
 */

const WIDTH = 320
const HEIGHT = 96
const PAD = 8

type Point = Readonly<{ at: number; cents: number }>

const pointsOf = (product: ProductDetail): readonly Point[] =>
  product.history
    .flatMap((row) => (row.priceStatus === 'ok' && row.priceCents !== null ? [{ at: row.observedAt, cents: row.priceCents }] : []))
    .toSorted((left, right) => left.at - right.at)

export function PriceTrend({ product }: Readonly<{ product: ProductDetail }>) {
  const points = pointsOf(product)
  const [first] = points
  const last = points.at(-1)
  if (first === undefined || last === undefined || points.length < 2) return null
  const low = Math.min(...points.map((point) => point.cents))
  const high = Math.max(...points.map((point) => point.cents))
  const span = Math.max(1, high - low)
  const time = Math.max(1, last.at - first.at)
  const x = (at: number): number => PAD + ((at - first.at) / time) * (WIDTH - 2 * PAD)
  const y = (cents: number): number => HEIGHT - PAD - ((cents - low) / span) * (HEIGHT - 2 * PAD)
  const line = points.map((point) => `${x(point.at).toFixed(1)},${y(point.cents).toFixed(1)}`).join(' ')
  const summary = `Price from ${moneyText(first.cents)} on ${formatDate(first.at)} to ${moneyText(last.cents)} on ${formatDate(last.at)}, between ${moneyText(low)} and ${moneyText(high)}`
  return (
    <figure className="flex flex-col gap-1.5">
      <svg role="img" aria-label={summary} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="h-24 w-full overflow-visible">
        <line x1={PAD} x2={WIDTH - PAD} y1={y(low)} y2={y(low)} className="stroke-border" strokeDasharray="3 3" />
        <line x1={PAD} x2={WIDTH - PAD} y1={y(high)} y2={y(high)} className="stroke-border" strokeDasharray="3 3" />
        <polyline points={line} fill="none" className="stroke-us" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point, index) => (
          <circle key={`${point.at}-${index}`} cx={x(point.at)} cy={y(point.cents)} r={3.5} className="fill-card stroke-us" strokeWidth={2} />
        ))}
      </svg>
      <figcaption className="flex justify-between text-[0.6875rem] text-muted-foreground tabular-nums">
        <span>
          {formatDate(first.at)} · {moneyText(first.cents)}
        </span>
        <span>
          High {moneyText(high)} · Low {moneyText(low)}
        </span>
        <span>
          {formatDate(last.at)} · {moneyText(last.cents)}
        </span>
      </figcaption>
    </figure>
  )
}
