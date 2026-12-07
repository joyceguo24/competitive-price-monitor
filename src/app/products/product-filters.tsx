import { Search, SlidersHorizontal, X } from 'lucide-react'
import Form from 'next/form'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { cardClass } from '@/components/ui/card'
import { FieldSync } from '@/components/ui/field-sync'
import { controlClass, Field, selectClass } from '@/components/ui/form-field'
import { PRICE_STATUSES } from '@/core/prices/price-fact'
import { SCOPE_VIEWS, type ProductList } from '@/db/queries/product-list'
import { cn } from '@/lib/utils'
import { PRICE_STATUS_LABELS, SCOPE_VIEW_LABELS } from './labels'
import { MAX_QUERY_LENGTH, type ProductAddress, productsHref } from './search-params'

const ANY = ''

type Choice = Readonly<{ value: string; label: string }>

/** A native list: it works with the keyboard, the browser's own search-as-you-type and every assistive technology. */
function SelectFilter({ label, name, value, choices }: Readonly<{ label: string; name: string; value: string; choices: readonly Choice[] }>) {
  return (
    <Field label={label}>
      <select name={name} defaultValue={value} className={selectClass}>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

function SearchField({ query }: Readonly<{ query: string }>) {
  return (
    <Field label="Search">
      <span className="relative">
        <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Title, item, model or brand…"
          autoComplete="off"
          spellCheck={false}
          maxLength={MAX_QUERY_LENGTH}
          className={cn(controlClass, 'pl-8')}
        />
      </span>
    </Field>
  )
}

type FiltersProps = Readonly<{ filters: ProductAddress; list: Pick<ProductList, 'retailers' | 'brands'> }>

/**
 * The filters are a GET form: they live in the address, so a view can be bookmarked, and the form works without any
 * script. The category is kept by a hidden field, and by Clear, which clears the filters within it.
 */
export function ProductFiltersForm({ filters, list }: FiltersProps) {
  const retailers = [{ value: ANY, label: 'All retailers' }, ...list.retailers.map((retailer) => ({ value: String(retailer.id), label: retailer.name }))]
  const brands = [{ value: ANY, label: 'All brands' }, ...list.brands.map((brand) => ({ value: brand, label: brand }))]
  const statuses = [{ value: ANY, label: 'Any status' }, ...PRICE_STATUSES.map((status) => ({ value: status, label: PRICE_STATUS_LABELS[status] }))]
  const scopes = SCOPE_VIEWS.map((view) => ({ value: view, label: SCOPE_VIEW_LABELS[view] }))
  const values = {
    q: filters.query ?? '',
    retailer: filters.retailerId === undefined ? ANY : String(filters.retailerId),
    brand: filters.brand ?? ANY,
    status: filters.priceStatus ?? ANY,
    scope: filters.scope ?? 'in',
  }
  return (
    <Form action="/products" aria-label="Filter products" className={cn(cardClass, 'flex flex-col gap-3 p-4')}>
      <FieldSync values={values} />
      {filters.category === undefined ? null : <input type="hidden" name="category" value={filters.category} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(14rem,2fr)_repeat(4,minmax(9rem,1fr))]">
        <SearchField query={values.q} />
        <SelectFilter label="Retailer" name="retailer" value={values.retailer} choices={retailers} />
        <SelectFilter label="Brand" name="brand" value={values.brand} choices={brands} />
        <SelectFilter label="Price status" name="status" value={values.status} choices={statuses} />
        <SelectFilter label="Products to list" name="scope" value={values.scope} choices={scopes} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={buttonVariants()}>
          <SlidersHorizontal aria-hidden="true" data-icon="inline-start" />
          Apply filters
        </button>
        <Link href={productsHref({ category: filters.category })} className={buttonVariants({ variant: 'ghost' })}>
          <X aria-hidden="true" data-icon="inline-start" />
          Clear
        </Link>
      </div>
    </Form>
  )
}
