import Link from 'next/link'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import type { PriceSpread } from '@/db/queries/compare-overview'
import { cn } from '@/lib/utils'
import { moneyText } from '../_pricing/format'
import { MATCH_TYPE_LABELS } from '../matches/labels'
import { PRODUCT_DETAIL_ID, productsHref } from '../products/search-params'
import { packText } from './labels'

/**
 * One product of ours beside every product of the competitor it was matched
 * with (after the "comparable competitor product" panel of the reference
 * screens): each priced for our pack size, ours in blue, with the average of
 * the competitor's prices marked.
 */

export const PRICE_SPREAD_ID = 'price-spread'

const productHref = (productId: number, category: string | undefined): string => `${productsHref({ category }, productId)}#${PRODUCT_DETAIL_ID}`

type SpreadProps = Readonly<{
  spread: PriceSpread
  closeHref: string
  /** The category's slug for the links to the Products page; undefined for the default category. */
  category: string | undefined
}>

export function PriceSpreadPanel({ spread, closeHref, category }: SpreadProps) {
  const theirs = spread.entries.filter((entry) => !entry.isOurs)
  const average = theirs.length === 0 ? null : Math.round(theirs.reduce((sum, entry) => sum + entry.forOurPackCents, 0) / theirs.length)
  const most = Math.max(1, ...spread.entries.map((entry) => entry.forOurPackCents))
  const ours = spread.entries.find((entry) => entry.isOurs)
  return (
    <Card as="section" id={PRICE_SPREAD_ID} aria-labelledby="price-spread-heading" className="scroll-mt-6">
      <CardHeader
        titleId="price-spread-heading"
        title={ours === undefined ? 'Price spread' : `Price spread: ${ours.title}`}
        description={`Every product the matching paired it with, each priced for our ${packText(spread.ourPackCount)}.${average === null ? '' : ` The dashed line is their average, ${moneyText(average)}.`}`}
        actions={
          <Link href={closeHref} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
            Close
          </Link>
        }
      />
      <CardContent>
        <ul className="relative flex flex-col gap-2.5">
          {average === null ? null : (
            <li aria-hidden="true" className="pointer-events-none absolute inset-y-0 border-l-2 border-dashed border-foreground/50" style={{ left: `calc(12rem + (100% - 16rem) * ${average / most})` }} />
          )}
          {spread.entries.map((entry) => (
            <li key={entry.productId} className="grid grid-cols-[11.5rem_minmax(0,1fr)_3.5rem] items-center gap-x-2">
              <span className="min-w-0">
                <Link href={productHref(entry.productId, category)} className={cn('line-clamp-1 text-xs underline-offset-4 hover:underline', entry.isOurs ? 'font-semibold' : 'text-foreground')} title={entry.title}>
                  {entry.title}
                </Link>
                <span className="block truncate text-[0.6875rem] text-muted-foreground">
                  {entry.retailerName}
                  {entry.matchType === null ? '' : ` · ${MATCH_TYPE_LABELS[entry.matchType]}`} · {packText(entry.packCount)}
                </span>
              </span>
              <span className="h-4 w-full">
                <span className={cn('block h-full', entry.isOurs ? 'bg-us' : entry.matchType === 'exact' ? 'bg-us-soft' : 'bg-them')} style={{ width: `${Math.max(2, Math.round((entry.forOurPackCents / most) * 100))}%` }} />
              </span>
              <span className="text-right text-xs font-medium tabular-nums">{moneyText(entry.forOurPackCents)}</span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}
