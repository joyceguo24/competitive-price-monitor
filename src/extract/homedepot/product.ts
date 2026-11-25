import { z } from 'zod'
import { normalizeGtin } from '@/core/gtin/gtin'
import type { PriceFact, StoreSeen } from '@/core/prices/price-fact'
import { describeIssues, type Extracted, extracted, notExtracted, parseProviderJson } from '../result'
import { availabilityAt, canonicalProductUrl, isStockElsewhere, pickImage, type StockReport, TEXT_LIMITS, toPriceFact } from './price'

/** Raise when a change to this parser changes what it writes; old observations are then superseded. */
export const HD_PRODUCT_EXTRACTOR_VERSION = 1

export type ProductDetail = Readonly<{
  externalId: string
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  /** GTIN-14, or null when the response has none or it fails its check digit. */
  upc: string | null
  /** The code exactly as the response gave it, kept for review when it was rejected. */
  upcRaw: string | null
  storeSku: string | null
  imageUrl: string | null
  rating: number | null
  reviewCount: number | null
  packQuantity: number | null
  /** The specification table as name and value, in the response's own words. */
  specifications: Readonly<Record<string, string>>
  /** Availability here is the stock figure as reported, whichever store holds it: see `stockAtStore`. */
  price: PriceFact
  /**
   * The id is the one the request asked for, echoed back. The product
   * response reports no store id of its own, so the name is left out here.
   */
  store: StoreSeen
  /** The stock figure and the store that holds it, which is a nearby store when the pinned one has none. */
  stock: StockReport
}>

const optionalText = z.string().trim().min(1).max(TEXT_LIMITS.short).optional().catch(undefined)
const optionalNumber = z.number().optional().catch(undefined)
const idText = z.union([z.string(), z.number()]).transform(String)

const specificationGroup = z.looseObject({
  value: z
    .array(
      z.looseObject({
        name: z.string().max(TEXT_LIMITS.short),
        value: z.union([z.string(), z.number()]).transform(String).pipe(z.string().max(TEXT_LIMITS.specificationValue)),
      }),
    )
    .max(TEXT_LIMITS.specifications),
})

const responseSchema = z.looseObject({
  search_parameters: z.looseObject({ store_id: idText.optional() }).optional(),
  product_results: z.looseObject({
    product_id: idText.pipe(z.string().regex(/^\d+$/)),
    title: z.string().trim().min(1).max(TEXT_LIMITS.title),
    link: z.string(),
    upc: optionalText,
    model_number: optionalText,
    store_sku_number: idText.optional().catch(undefined),
    rating: optionalNumber,
    reviews: optionalNumber,
    price: optionalNumber,
    promotion: z.looseObject({ type: optionalText, original: optionalNumber }).optional().catch(undefined),
    package_quantity: optionalNumber,
    brand: z.looseObject({ name: optionalText }).optional().catch(undefined),
    images: z.array(z.array(z.string())).optional().catch(undefined),
    specifications: z.array(specificationGroup).max(TEXT_LIMITS.specifications).optional().catch(undefined),
    fulfillment: z.looseObject({ quantity: optionalNumber, store: optionalText }).optional().catch(undefined),
  }),
})

type Specifications = z.infer<typeof responseSchema>['product_results']['specifications']

const flattenSpecifications = (groups: Specifications): Readonly<Record<string, string>> =>
  Object.fromEntries((groups ?? []).flatMap((group) => group.value.map((entry) => [entry.name.trim(), entry.value.trim()])))

const wholePositive = (value: number | undefined): number | null =>
  value !== undefined && Number.isInteger(value) && value > 0 ? value : null

/** Parses one Home Depot product response. */
export function extractProduct(body: string): Extracted<ProductDetail> {
  const json = parseProviderJson(body)
  if (!json.ok) return json
  const parsed = responseSchema.safeParse(json.value)
  if (!parsed.success) return notExtracted('schema_mismatch', describeIssues(parsed.error.issues))
  const product = parsed.data.product_results
  const url = canonicalProductUrl(product.link)
  if (url === null) return notExtracted('schema_mismatch', 'product_results.link: not a Home Depot address')
  const gtin = product.upc === undefined ? null : normalizeGtin(product.upc)
  const stock = { quantity: product.fulfillment?.quantity, storeName: product.fulfillment?.store, distance: undefined }
  return extracted({
    externalId: product.product_id,
    title: product.title,
    url,
    brandRaw: product.brand?.name ?? null,
    modelRaw: product.model_number ?? null,
    upc: gtin !== null && gtin.ok ? gtin.gtin14 : null,
    upcRaw: product.upc ?? null,
    storeSku: product.store_sku_number ?? null,
    imageUrl: pickImage(product.images),
    rating: product.rating ?? null,
    reviewCount: product.reviews === undefined ? null : Math.trunc(product.reviews),
    packQuantity: wholePositive(product.package_quantity),
    specifications: flattenSpecifications(product.specifications),
    price: toPriceFact({
      price: product.price,
      original: product.promotion?.original,
      promoText: product.promotion?.type,
      availability: availabilityAt(stock, null),
    }),
    store: { id: parsed.data.search_parameters?.store_id ?? null, name: null },
    stock,
  })
}

/** True when the product's stock figure is held by a store other than the pinned one. */
export const isHeldElsewhere = (detail: ProductDetail, pinnedStoreName: string | null): boolean =>
  isStockElsewhere(detail.stock, pinnedStoreName)

/**
 * The product with its availability stated for the pinned store. The product
 * response names the store its stock figure belongs to but not the pinned
 * one, so the caller supplies the name the search pages reported.
 */
export function stockAtStore(detail: ProductDetail, pinnedStoreName: string | null): ProductDetail {
  return { ...detail, price: { ...detail.price, availability: availabilityAt(detail.stock, pinnedStoreName) } }
}
