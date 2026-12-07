import { ExternalLink } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import { Callout } from '@/components/ui/callout'
import { tableClass } from '@/components/ui/data-table'
import { PanelSection } from '@/components/ui/panel-layout'
import { SidePanel } from '@/components/ui/side-panel'
import type { MatchList } from '@/db/queries/match-list'
import type { ProductDetail } from '@/db/queries/product-list'
import { formatDate, formatDateTime } from '@/lib/format'
import { SimulatedBadge } from '../_pricing/simulated'
import { AVAILABILITY_LABELS, moneyText, priceText } from './labels'
import { PriceTrend } from './price-trend'
import { ProductAttributesTable } from './product-attributes'
import { productFacts } from './product-facts'
import { ProductMatches } from './product-matches'
import { PRODUCT_DETAIL_ID, type ProductAddress, productsHref } from './search-params'

const PAGE_KIND_LABELS = { listing: 'Search result', detail: 'Product call' } as const

/** Where a reading came from: a price sheet, the retailer's own product page, or the data API's search or product call. */
const sourceOf = (product: ProductDetail, pageKind: keyof typeof PAGE_KIND_LABELS): string => {
  if (product.isHandEntered) return 'Price sheet'
  return product.isFromOwnSite ? 'Product page' : PAGE_KIND_LABELS[pageKind]
}

function Facts({ product }: Readonly<{ product: ProductDetail }>) {
  return (
    <dl className="grid grid-cols-1 gap-x-5 gap-y-1 text-sm sm:grid-cols-[minmax(7.5rem,max-content)_minmax(0,1fr)] sm:gap-y-1.5">
      {/* A row of the specification table may carry the name of a fixed fact, so the place is part of the key. */}
      {productFacts(product).map(([name, value], index) => (
        <div key={`${index}:${name}`} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="mb-1.5 break-words sm:mb-0">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const CELL = 'py-2 pr-3 align-top'

function History({ product }: Readonly<{ product: ProductDetail }>) {
  if (product.history.length === 0) return <p className="text-sm text-muted-foreground">No price has been recorded.</p>
  return (
    <div className="overflow-x-auto">
      <table className={tableClass}>
        <caption className="sr-only">Price observations, newest first</caption>
        <thead className="text-xs text-muted-foreground">
          <tr>
            <th className="py-1.5 pr-3 font-medium">Observed</th>
            <th className="py-1.5 pr-3 text-right font-medium">Price</th>
            <th className="py-1.5 pr-3 text-right font-medium">Regular price</th>
            <th className="py-1.5 pr-3 font-medium">Stock</th>
            <th className="py-1.5 font-medium">Read from</th>
          </tr>
        </thead>
        <tbody>
          {product.history.map((row) => (
            <tr key={row.id} className="border-t border-border/70">
              <td className={`${CELL} whitespace-nowrap`}>{product.isHandEntered ? formatDate(row.observedAt) : formatDateTime(row.observedAt)}</td>
              <td className={`${CELL} text-right whitespace-nowrap tabular-nums`}>
                <span className="font-medium">{priceText(row)}</span>
                {row.needsConfirmation && (
                  <Badge tone="warning" size="sm" className="ml-1.5">
                    Needs confirmation
                  </Badge>
                )}
              </td>
              <td className={`${CELL} text-right tabular-nums`}>{row.regularPriceCents === null ? '' : moneyText(row.regularPriceCents)}</td>
              <td className={CELL}>{AVAILABILITY_LABELS[row.availability]}</td>
              <td className="py-2 align-top text-muted-foreground">{sourceOf(product, row.pageKind)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Outbound({ product }: Readonly<{ product: ProductDetail }>) {
  if (product.isSimulated) {
    return (
      <Callout tone="simulated">
        <p>A made-up row for development. It is not a real product and has no page to open.</p>
      </Callout>
    )
  }
  return (
    <a href={product.url} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: 'outline' })}>
      Open on the retailer&apos;s site
      <ExternalLink aria-hidden="true" data-icon="inline-end" />
    </a>
  )
}

type DetailProps = Readonly<{ product: ProductDetail; filters: ProductAddress; matches: MatchList }>

/** One product in full, in a panel beside the list: its facts, what normalizing read, its prices and its matches. */
export function ProductDetailPanel({ product, filters, matches }: DetailProps) {
  const header = (
    <>
      <h2 id="product-detail-heading" className="text-base font-semibold text-pretty">
        {product.title}
        {product.isSimulated ? <SimulatedBadge /> : null}
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        {product.retailerName} · Item {product.externalId}
      </p>
    </>
  )
  return (
    <SidePanel id={PRODUCT_DETAIL_ID} labelledBy="product-detail-heading" closeHref={productsHref(filters)} openKey={product.id} header={header}>
      <div className="flex flex-col gap-4">
        <Facts product={product} />
        <PanelSection title="Normalized attributes">
          <ProductAttributesTable product={product} />
        </PanelSection>
        <PanelSection title="Price observations, newest first">
          <div className="flex flex-col gap-3">
            <PriceTrend product={product} />
            <History product={product} />
          </div>
        </PanelSection>
        <PanelSection title="Matches">
          <ProductMatches productId={product.id} matches={matches} category={filters.category} />
        </PanelSection>
        <div className="border-t pt-4">
          <Outbound product={product} />
        </div>
      </div>
    </SidePanel>
  )
}
