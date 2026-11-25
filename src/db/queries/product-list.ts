import { and, asc, desc, eq, isNotNull, sql } from 'drizzle-orm'
import type { Availability, PriceStatus } from '@/core/prices/price-fact'
import type { Executor } from '../connection'
import { parseJsonColumn, rawAttributesSchema } from '../json-columns'
import { createPriceObservationRepository, type PriceObservation } from '../repositories/price-observations'
import { createRetailerRepository } from '../repositories/retailers'
import { createSheetImportRepository } from '../repositories/sheet-imports'
import { priceObservations, products, retailers } from '../schema'

/** What the Products page shows: every collected product with its latest price, and one product in full. */

export type ProductFilters = Readonly<{
  retailerId?: number
  brand?: string
  priceStatus?: PriceStatus
}>

export type LatestPrice = Readonly<{
  priceStatus: PriceStatus
  priceCents: number | null
  regularPriceCents: number | null
  isPromo: boolean
  promoText: string | null
  availability: Availability
  observedAt: number
}>

export type ProductRow = Readonly<{
  id: number
  retailerName: string
  externalId: string
  title: string
  brand: string | null
  model: string | null
  status: 'active' | 'delisted'
  isSimulated: boolean
  /** Null when no price has been recorded for the product. */
  latest: LatestPrice | null
}>

export type ProductList = Readonly<{
  /** Products collected in total, before any filter. */
  collected: number
  /** Products matching the filters; `rows` holds at most the page limit of them. */
  matching: number
  rows: readonly ProductRow[]
  retailers: readonly Readonly<{ id: number; name: string }>[]
  brands: readonly string[]
}>

export type ProductDetail = ProductRow &
  Readonly<{
    url: string
    upc: string | null
    imageUrl: string | null
    specifications: Readonly<Record<string, string>>
    packQuantity: number | null
    firstSeenAt: number
    lastSeenAt: number
    detailsFetchedAt: number | null
    /** True when the retailer's prices are typed into a price sheet rather than collected. */
    isHandEntered: boolean
    /** Current observations, newest first. */
    history: readonly PriceHistoryRow[]
  }>

/** One recorded price. `needsConfirmation`: the import flagged it and nobody has confirmed it yet. */
export type PriceHistoryRow = PriceObservation & Readonly<{ needsConfirmation: boolean }>

/** The newest observation of a product that no later parser version has replaced. */
const latestObservation = sql`${priceObservations.id} = (
  select o.id from price_observations o
  where o.product_id = ${products.id} and o.superseded_at is null
  order by o.observed_at desc, o.id desc limit 1
)`

const rowColumns = {
  id: products.id,
  retailerName: retailers.name,
  externalId: products.externalId,
  title: products.title,
  brand: products.brandRaw,
  model: products.modelRaw,
  status: products.status,
  isSimulated: products.isSimulated,
  priceStatus: priceObservations.priceStatus,
  priceCents: priceObservations.priceCents,
  regularPriceCents: priceObservations.regularPriceCents,
  isPromo: priceObservations.isPromo,
  promoText: priceObservations.promoText,
  availability: priceObservations.availability,
  observedAt: priceObservations.observedAt,
}

type RawRow = {
  id: number
  retailerName: string
  externalId: string
  title: string
  brand: string | null
  model: string | null
  status: 'active' | 'delisted'
  isSimulated: boolean
  priceStatus: PriceStatus | null
  priceCents: number | null
  regularPriceCents: number | null
  isPromo: boolean | null
  promoText: string | null
  availability: Availability | null
  observedAt: number | null
}

const toRow = (row: RawRow): ProductRow => ({
  id: row.id,
  retailerName: row.retailerName,
  externalId: row.externalId,
  title: row.title,
  brand: row.brand,
  model: row.model,
  status: row.status,
  isSimulated: row.isSimulated,
  latest:
    row.priceStatus === null || row.availability === null || row.observedAt === null
      ? null
      : {
          priceStatus: row.priceStatus,
          priceCents: row.priceCents,
          regularPriceCents: row.regularPriceCents,
          isPromo: row.isPromo ?? false,
          promoText: row.promoText,
          availability: row.availability,
          observedAt: row.observedAt,
        },
})

const joined = (executor: Executor) =>
  executor
    .select(rowColumns)
    .from(products)
    .innerJoin(retailers, eq(retailers.id, products.retailerId))
    .leftJoin(priceObservations, latestObservation)

const conditions = (filters: ProductFilters) =>
  and(
    filters.retailerId === undefined ? undefined : eq(products.retailerId, filters.retailerId),
    filters.brand === undefined ? undefined : eq(products.brandRaw, filters.brand),
    filters.priceStatus === undefined ? undefined : eq(priceObservations.priceStatus, filters.priceStatus),
  )

export function loadProductList(executor: Executor, filters: ProductFilters, limit: number): ProductList {
  const count = (where: ReturnType<typeof conditions>): number =>
    executor
      .select({ total: sql<number>`count(*)` })
      .from(products)
      .leftJoin(priceObservations, latestObservation)
      .where(where)
      .get()?.total ?? 0
  const rows = joined(executor)
    .where(conditions(filters))
    .orderBy(asc(retailers.name), asc(products.brandRaw), asc(products.title), asc(products.id))
    .limit(limit)
    .all()
  const brands = executor
    .selectDistinct({ brand: products.brandRaw })
    .from(products)
    .where(isNotNull(products.brandRaw))
    .orderBy(asc(products.brandRaw))
    .all()
  return {
    collected: count(undefined),
    matching: count(conditions(filters)),
    rows: rows.map(toRow),
    retailers: createRetailerRepository(executor)
      .findAll()
      .map((retailer) => ({ id: retailer.id, name: retailer.name })),
    brands: brands.flatMap((row) => (row.brand === null ? [] : [row.brand])),
  }
}

export function loadProductDetail(executor: Executor, productId: number, historyLimit: number): ProductDetail | null {
  const row = joined(executor).where(eq(products.id, productId)).orderBy(desc(products.id)).get()
  const product = executor.select().from(products).where(eq(products.id, productId)).get()
  if (row === undefined || product === undefined) return null
  const warnings = createSheetImportRepository(executor)
  const raw = product.rawAttributes === null ? null : parseJsonColumn(rawAttributesSchema, product.rawAttributes, 'products.raw_attributes')
  return {
    ...toRow(row),
    url: product.url,
    upc: product.upc,
    imageUrl: product.imageUrl,
    specifications: raw?.specifications ?? {},
    packQuantity: raw?.pack_quantity ?? null,
    firstSeenAt: product.firstSeenAt,
    lastSeenAt: product.lastSeenAt,
    detailsFetchedAt: product.detailsFetchedAt,
    isHandEntered: createRetailerRepository(executor).findById(product.retailerId)?.acquireMode === 'import',
    history: createPriceObservationRepository(executor)
      .findCurrentByProduct(productId, historyLimit)
      .map((row) => ({ ...row, needsConfirmation: warnings.hasOpenWarning(row.id) })),
  }
}
