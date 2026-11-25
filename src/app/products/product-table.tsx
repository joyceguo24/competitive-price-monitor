import Link from 'next/link'
import type { ProductFilters, ProductRow } from '@/db/queries/product-list'
import { formatDateTime } from '@/lib/format'
import { AVAILABILITY_LABELS, moneyText, priceText, SCOPE_REASON_LABELS, sizeText } from './labels'
import { PRODUCT_DETAIL_ID, productsHref } from './search-params'

const CELL = 'py-1.5 pr-4 align-top'

function PriceCell({ row }: Readonly<{ row: ProductRow }>) {
  const { latest } = row
  return (
    <td className={`${CELL} tabular-nums`}>
      {priceText(latest)}
      {latest?.isPromo === true && latest.regularPriceCents !== null ? (
        <span className="ml-2 text-xs text-muted-foreground">
          was {moneyText(latest.regularPriceCents)}
          {latest.promoText === null ? '' : ` (${latest.promoText})`}
        </span>
      ) : null}
    </td>
  )
}

const BADGE = 'ml-2 rounded border px-1 text-xs'

/** Why a product is set aside, or that it lacks an attribute. Nothing for a product that is compared and complete. */
function ScopeBadge({ row }: Readonly<{ row: ProductRow }>) {
  const { scope } = row
  if (scope === null) return null
  if (!scope.inScope) return <span className={BADGE}>Not compared: {scope.reason === null ? 'no reason recorded' : SCOPE_REASON_LABELS[scope.reason]}</span>
  return scope.isComplete ? null : <span className={BADGE}>Missing an attribute</span>
}

/** "AA × 36" for a compared product; empty until normalized, or when the size is not one that is compared. */
function sizeAndCount(row: ProductRow): string {
  const { scope } = row
  if (scope === null || !scope.inScope) return ''
  return scope.packCount === null ? sizeText(scope.size) : `${sizeText(scope.size)} × ${scope.packCount}`
}

type TableProps = Readonly<{ rows: readonly ProductRow[]; filters: ProductFilters; openProductId: number | undefined }>

export function ProductTable({ rows, filters, openProductId }: TableProps) {
  return (
    <table className="w-full text-left text-sm">
      <caption className="sr-only">Collected products with their latest price</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 pr-4 font-normal">Product</th>
          <th className="py-1 pr-4 font-normal">Retailer</th>
          <th className="py-1 pr-4 font-normal">Brand</th>
          <th className="py-1 pr-4 font-normal">Size and count</th>
          <th className="py-1 pr-4 font-normal">Latest price</th>
          <th className="py-1 pr-4 font-normal">Stock</th>
          <th className="py-1 font-normal">Seen</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className="border-t" aria-current={row.id === openProductId ? 'true' : undefined}>
            <th scope="row" className={`${CELL} font-normal`}>
              <Link href={`${productsHref(filters, row.id)}#${PRODUCT_DETAIL_ID}`} className="underline-offset-4 hover:underline">
                {row.title}
              </Link>
              {row.isSimulated ? <span className={BADGE}>Simulated</span> : null}
              {row.status === 'delisted' ? <span className={BADGE}>No longer listed</span> : null}
              <ScopeBadge row={row} />
            </th>
            <td className={CELL}>{row.retailerName}</td>
            <td className={CELL}>{row.brand ?? 'Unknown'}</td>
            <td className={`${CELL} whitespace-nowrap`}>{sizeAndCount(row)}</td>
            <PriceCell row={row} />
            <td className={CELL}>{row.latest === null ? '' : AVAILABILITY_LABELS[row.latest.availability]}</td>
            <td className="py-1.5 align-top text-muted-foreground">{row.latest === null ? '' : formatDateTime(row.latest.observedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
