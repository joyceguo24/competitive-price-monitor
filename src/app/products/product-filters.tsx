import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { PRICE_STATUSES } from '@/core/prices/price-fact'
import { SCOPE_VIEWS, type ProductFilters, type ProductList } from '@/db/queries/product-list'
import { PRICE_STATUS_LABELS, SCOPE_VIEW_LABELS } from './labels'

const SELECT_CLASS = 'h-9 rounded-md border bg-background px-2 text-sm'
const ANY = ''

type FiltersProps = Readonly<{ filters: ProductFilters; list: Pick<ProductList, 'retailers' | 'brands'> }>

/** A plain GET form: the filters live in the address, so it works without any script. */
export function ProductFiltersForm({ filters, list }: FiltersProps) {
  return (
    <form method="get" action="/products" className="flex flex-wrap items-end gap-3" aria-label="Filter products">
      <label className="flex flex-col gap-1 text-sm">
        Retailer
        <select name="retailer" defaultValue={filters.retailerId ?? ANY} className={SELECT_CLASS}>
          <option value={ANY}>All retailers</option>
          {list.retailers.map((retailer) => (
            <option key={retailer.id} value={retailer.id}>
              {retailer.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Brand
        <select name="brand" defaultValue={filters.brand ?? ANY} className={SELECT_CLASS}>
          <option value={ANY}>All brands</option>
          {list.brands.map((brand) => (
            <option key={brand} value={brand}>
              {brand}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Price status
        <select name="status" defaultValue={filters.priceStatus ?? ANY} className={SELECT_CLASS}>
          <option value={ANY}>Any status</option>
          {PRICE_STATUSES.map((status) => (
            <option key={status} value={status}>
              {PRICE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Products to list
        <select name="scope" defaultValue={filters.scope ?? 'in'} className={SELECT_CLASS}>
          {SCOPE_VIEWS.map((view) => (
            <option key={view} value={view}>
              {SCOPE_VIEW_LABELS[view]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className={buttonVariants({ variant: 'outline' })}>
        Apply filters
      </button>
      <Link href="/products" className="pb-2 text-sm underline underline-offset-4">
        Clear
      </Link>
    </form>
  )
}
