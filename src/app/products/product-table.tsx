import Link from 'next/link'
import type { ProductFilters, ProductRow } from '@/db/queries/product-list'
import { formatDateTime } from '@/lib/format'
import { AVAILABILITY_LABELS, moneyText, priceText } from './labels'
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
              {row.isSimulated ? <span className="ml-2 rounded border px-1 text-xs">Simulated</span> : null}
              {row.status === 'delisted' ? <span className="ml-2 rounded border px-1 text-xs">No longer listed</span> : null}
            </th>
            <td className={CELL}>{row.retailerName}</td>
            <td className={CELL}>{row.brand ?? 'Unknown'}</td>
            <PriceCell row={row} />
            <td className={CELL}>{row.latest === null ? '' : AVAILABILITY_LABELS[row.latest.availability]}</td>
            <td className="py-1.5 align-top text-muted-foreground">{row.latest === null ? '' : formatDateTime(row.latest.observedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
