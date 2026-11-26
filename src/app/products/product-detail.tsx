import Link from 'next/link'
import type { MatchList } from '@/db/queries/match-list'
import type { ProductDetail, ProductFilters } from '@/db/queries/product-list'
import { formatDate, formatDateTime } from '@/lib/format'
import { AVAILABILITY_LABELS, moneyText, priceText } from './labels'
import { ProductAttributesTable } from './product-attributes'
import { ProductMatches } from './product-matches'
import { PRODUCT_DETAIL_ID, productsHref } from './search-params'

const PAGE_KIND_LABELS = { listing: 'Search result', detail: 'Product call' } as const

function Facts({ product }: Readonly<{ product: ProductDetail }>) {
  // A price sheet gives a date, not a time.
  const seen = product.isHandEntered ? formatDate : formatDateTime
  const facts: readonly (readonly [string, string])[] = [
    ['Retailer', product.retailerName],
    ['Item number', product.externalId],
    ['Brand', product.brand ?? 'Unknown'],
    ['Model', product.model ?? 'Unknown'],
    ['Barcode (GTIN-14)', product.upc ?? 'Not known'],
    ['Pack quantity', product.packQuantity === null ? 'Not known' : String(product.packQuantity)],
    ['First seen', seen(product.firstSeenAt)],
    ['Last seen', seen(product.lastSeenAt)],
    ...(product.isHandEntered
      ? []
      : ([['Product details fetched', product.detailsFetchedAt === null ? 'Not yet' : formatDateTime(product.detailsFetchedAt)]] as const)),
    ...Object.entries(product.specifications),
  ]
  return (
    <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1 text-sm">
      {facts.map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function History({ product }: Readonly<{ product: ProductDetail }>) {
  if (product.history.length === 0) return <p className="text-sm text-muted-foreground">No price has been recorded.</p>
  return (
    <table className="w-full text-left text-sm">
      <caption className="mb-1 text-left text-muted-foreground">Price observations, newest first</caption>
      <thead className="text-muted-foreground">
        <tr>
          <th className="py-1 pr-4 font-normal">Observed</th>
          <th className="py-1 pr-4 font-normal">Price</th>
          <th className="py-1 pr-4 font-normal">Regular price</th>
          <th className="py-1 pr-4 font-normal">Stock</th>
          <th className="py-1 font-normal">Read from</th>
        </tr>
      </thead>
      <tbody>
        {product.history.map((row) => (
          <tr key={row.id} className="border-t">
            <td className="py-1.5 pr-4">{product.isHandEntered ? formatDate(row.observedAt) : formatDateTime(row.observedAt)}</td>
            <td className="py-1.5 pr-4 tabular-nums">
              {priceText(row)}
              {row.needsConfirmation && <span className="ml-2 rounded-full border px-2 py-0.5 text-xs">Needs confirmation</span>}
            </td>
            <td className="py-1.5 pr-4 tabular-nums">{row.regularPriceCents === null ? '' : moneyText(row.regularPriceCents)}</td>
            <td className="py-1.5 pr-4">{AVAILABILITY_LABELS[row.availability]}</td>
            <td className="py-1.5">{product.isHandEntered ? 'Price sheet' : PAGE_KIND_LABELS[row.pageKind]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type DetailProps = Readonly<{ product: ProductDetail; filters: ProductFilters; matches: MatchList }>

export function ProductDetailPanel({ product, filters, matches }: DetailProps) {
  return (
    <section
      id={PRODUCT_DETAIL_ID}
      tabIndex={-1}
      aria-labelledby="product-detail-heading"
      className="flex scroll-mt-4 flex-col gap-4 rounded-lg border p-4"
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id="product-detail-heading" className="text-base font-medium">
          {product.title}
        </h2>
        <Link href={productsHref(filters)} className="shrink-0 text-sm underline underline-offset-4" scroll={false}>
          Close
        </Link>
      </div>
      <Facts product={product} />
      <ProductAttributesTable product={product} />
      <History product={product} />
      <ProductMatches productId={product.id} matches={matches} />
      {product.isSimulated ? (
        <p className="text-sm text-muted-foreground">A made-up row for development. It is not a real product and has no page to open.</p>
      ) : (
        <p className="text-sm">
          <a href={product.url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4">
            Open on the retailer&apos;s site
          </a>
        </p>
      )}
    </section>
  )
}
