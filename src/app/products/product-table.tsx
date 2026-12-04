import Link from 'next/link'
import { Badge, StatusDot, type BadgeTone } from '@/components/ui/badge'
import { numericClass, RowHeader, rowClass, TableFrame, tableClass, Td, Th, theadClass } from '@/components/ui/data-table'
import type { Availability } from '@/core/prices/price-fact'
import type { ProductRow } from '@/db/queries/product-list'
import { formatDateTime } from '@/lib/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { labelsFor } from '../_profiles/labels'
import { AVAILABILITY_LABELS, moneyText, priceText } from './labels'
import { PRODUCT_DETAIL_ID, type ProductAddress, productsHref } from './search-params'

export const AVAILABILITY_TONES: Readonly<Record<Availability, BadgeTone>> = { in_stock: 'success', limited: 'warning', out_of_stock: 'danger', unknown: 'neutral' }

function PriceCell({ row }: Readonly<{ row: ProductRow }>) {
  const { latest } = row
  return (
    <Td className={numericClass}>
      <span className="font-medium">{priceText(latest)}</span>
      {latest?.isPromo === true && latest.regularPriceCents !== null ? (
        <span className="block text-xs text-muted-foreground">
          was {moneyText(latest.regularPriceCents)}
          {latest.promoText === null ? '' : ` (${latest.promoText})`}
        </span>
      ) : null}
    </Td>
  )
}

/** Why a product is set aside, or that it lacks an attribute. Nothing for a product that is compared and complete. */
function ScopeBadge({ row }: Readonly<{ row: ProductRow }>) {
  const { scope } = row
  if (scope === null) return null
  if (!scope.inScope) {
    return (
      <Badge tone="neutral" size="sm" className="whitespace-normal">
        Not compared: {scope.reason === null ? 'no reason recorded' : labelsFor(row.profile).scopeReason(scope.reason)}
      </Badge>
    )
  }
  return scope.isComplete ? null : (
    <Badge tone="warning" size="sm">
      Missing an attribute
    </Badge>
  )
}

/** "AA × 36", "13 gal × 40" for a compared product, in the words of its profile; empty until normalized, or when the product is not compared. */
function sizeAndCount(row: ProductRow): string {
  const { scope } = row
  if (scope === null || !scope.inScope) return ''
  const size = labelsFor(row.profile).value('size', scope.size)
  return scope.packCount === null ? size : `${size} × ${scope.packCount}`
}

function ProductCell({ row, filters }: Readonly<{ row: ProductRow; filters: ProductAddress }>) {
  const hasBadges = row.isSimulated || row.status === 'delisted' || (row.scope !== null && (!row.scope.inScope || !row.scope.isComplete))
  return (
    <RowHeader className="min-w-64">
      <Link
        href={`${productsHref(filters, row.id)}#${PRODUCT_DETAIL_ID}`}
        scroll={false}
        title={row.title}
        className="line-clamp-2 font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
      >
        {row.title}
      </Link>
      {hasBadges ? (
        <span className="mt-1 flex flex-wrap gap-1">
          {row.isSimulated ? <SimulatedBadge className="ml-0" /> : null}
          {row.status === 'delisted' ? (
            <Badge tone="warning" size="sm">
              No longer listed
            </Badge>
          ) : null}
          <ScopeBadge row={row} />
        </span>
      ) : null}
    </RowHeader>
  )
}

type TableProps = Readonly<{
  rows: readonly ProductRow[]
  filters: ProductAddress
  openProductId: number | undefined
  /** What the category calls the first key: "Size" for batteries. */
  sizeName: string
}>

export function ProductTable({ rows, filters, openProductId, sizeName }: TableProps) {
  return (
    <TableFrame scrollable>
      <table className={tableClass}>
        <caption className="sr-only">Collected products with their latest price</caption>
        <thead className={theadClass}>
          <tr>
            <Th scope="col">Product</Th>
            <Th scope="col">Retailer</Th>
            <Th scope="col">Brand</Th>
            <Th scope="col">{`${sizeName} and count`}</Th>
            <Th scope="col" className="text-right">
              Latest price
            </Th>
            <Th scope="col">Stock</Th>
            <Th scope="col">Seen</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={rowClass} aria-current={row.id === openProductId ? 'true' : undefined}>
              <ProductCell row={row} filters={filters} />
              <Td className="whitespace-nowrap">{row.retailerName}</Td>
              <Td>{row.brand ?? 'Unknown'}</Td>
              <Td className="whitespace-nowrap tabular-nums">{sizeAndCount(row)}</Td>
              <PriceCell row={row} />
              <Td className="whitespace-nowrap">
                {row.latest === null ? (
                  ''
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <StatusDot tone={AVAILABILITY_TONES[row.latest.availability]} />
                    {AVAILABILITY_LABELS[row.latest.availability]}
                  </span>
                )}
              </Td>
              <Td className="text-xs whitespace-nowrap text-muted-foreground">{row.latest === null ? '' : formatDateTime(row.latest.observedAt)}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableFrame>
  )
}
