import { z } from 'zod'
import { PRICE_STATUSES } from '@/core/prices/price-fact'
import { SCOPE_VIEWS, type ProductFilters } from '@/db/queries/product-list'
import { categoryParamSchema } from '../_categories/category-param'

/**
 * The Products page keeps its category, filters and the open product in the
 * address, so a view can be bookmarked. Everything in an address is
 * untrusted: a value that does not validate is ignored, never passed on.
 */

const MAX_BRAND_LENGTH = 100
/** The longest search the address and the search box accept. */
export const MAX_QUERY_LENGTH = 100
/** The open product's panel. Row links point at it, so opening a product moves the reader to it. */
export const PRODUCT_DETAIL_ID = 'product-detail'
const first = (value: unknown): unknown => (Array.isArray(value) ? value[0] : value)
const id = z.preprocess(first, z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER)).optional().catch(undefined)

const schema = z.object({
  category: categoryParamSchema,
  q: z.preprocess(first, z.string().trim().min(1).max(MAX_QUERY_LENGTH)).optional().catch(undefined),
  retailer: id,
  brand: z.preprocess(first, z.string().trim().min(1).max(MAX_BRAND_LENGTH)).optional().catch(undefined),
  status: z.preprocess(first, z.enum(PRICE_STATUSES)).optional().catch(undefined),
  scope: z.preprocess(first, z.enum(SCOPE_VIEWS)).optional().catch(undefined),
  product: id,
})

export type RawSearchParams = Readonly<Record<string, string | string[] | undefined>>

/** The filters as the address holds them: the category by its slug (left out for the default one), never by its id. */
export type ProductAddress = Omit<ProductFilters, 'categoryId'> & Readonly<{ category?: string }>

export type ProductView = Readonly<{ filters: ProductAddress; productId: number | undefined }>

export function parseProductView(raw: RawSearchParams): ProductView {
  const parsed = schema.parse(raw)
  return {
    filters: {
      ...(parsed.category === undefined ? {} : { category: parsed.category }),
      ...(parsed.q === undefined ? {} : { query: parsed.q }),
      ...(parsed.retailer === undefined ? {} : { retailerId: parsed.retailer }),
      ...(parsed.brand === undefined ? {} : { brand: parsed.brand }),
      ...(parsed.status === undefined ? {} : { priceStatus: parsed.status }),
      ...(parsed.scope === undefined ? {} : { scope: parsed.scope }),
    },
    productId: parsed.product,
  }
}

/** The address of the Products page for a set of filters, optionally with one product open. */
export function productsHref(filters: ProductAddress, productId?: number): string {
  const params = new URLSearchParams({
    ...(filters.category === undefined ? {} : { category: filters.category }),
    ...(filters.query === undefined ? {} : { q: filters.query }),
    ...(filters.retailerId === undefined ? {} : { retailer: String(filters.retailerId) }),
    ...(filters.brand === undefined ? {} : { brand: filters.brand }),
    ...(filters.priceStatus === undefined ? {} : { status: filters.priceStatus }),
    ...(filters.scope === undefined ? {} : { scope: filters.scope }),
    ...(productId === undefined ? {} : { product: String(productId) }),
  })
  const query = params.toString()
  return query === '' ? '/products' : `/products?${query}`
}
