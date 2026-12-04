import { and, asc, desc, eq, isNotNull, isNull, or, type SQL, sql } from 'drizzle-orm'
import { DEFAULTS } from '@/config/defaults'
import { SCOPE_REASONS, SIZES } from '@/core/normalize/types'
import type { Availability, PriceStatus } from '@/core/prices/price-fact'
import { isProfileId, type ProfileId } from '@/core/profiles/types'
import type { Executor } from '../connection'
import { parseJsonColumn, productAttributesSchema, rawAttributesSchema, readJsonColumn, type StoredProductAttributes } from '../json-columns'
import { createPriceObservationRepository, type PriceObservation } from '../repositories/price-observations'
import { createRetailerRepository } from '../repositories/retailers'
import { createSheetImportRepository } from '../repositories/sheet-imports'
import { priceObservations, products, retailers } from '../schema'
import { productInCategory } from './category-scope'

/** What the Products page shows: every collected product with its latest price, and one product in full. */

/**
 * Which products to list by scope (design doc 6.3). `in` is the default:
 * products that are compared, and products not normalized yet. `out` lists
 * what the scope filter set aside, so a wrong decision can be seen.
 * `incomplete` lists in-scope products missing a size, chemistry or pack count.
 */
export const SCOPE_VIEWS = ['in', 'out', 'incomplete', 'all'] as const
export type ScopeView = (typeof SCOPE_VIEWS)[number]

export type ProductFilters = Readonly<{
  /** Only the products of this root category: filed under it or a category switched on below it. Counts and brands too. */
  categoryId?: number
  /** Words to find in a product's title, item number, model or brand, whatever their case. */
  query?: string
  retailerId?: number
  brand?: string
  priceStatus?: PriceStatus
  scope?: ScopeView
}>

/**
 * What normalizing said about a product. A battery's reason and size are
 * kept only when they are ones batteries know; another profile's are its
 * own words' keys (`ProductRow.profile` says whose).
 */
export type ProductScope = Readonly<{
  inScope: boolean
  reason: string | null
  /** The three keys matching reads and the pack count are all known. */
  isComplete: boolean
  /** The value of the first key: a battery's size, a bag's capacity. `unknown` when not read. */
  size: string
  packCount: number | null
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
  /** The profile that read the product, which words its size and reason; batteries' until it is read. */
  profile: ProfileId
  /** Null until the product has been normalized. */
  scope: ProductScope | null
  /** Null when no price has been recorded for the product. */
  latest: LatestPrice | null
}>

export type ProductList = Readonly<{
  /** Products collected in total (in the category, when there is one), before any other filter. */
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
    /** The normalized attribute record, or null until the product has been normalized. */
    attributes: StoredProductAttributes | null
    firstSeenAt: number
    lastSeenAt: number
    detailsFetchedAt: number | null
    /** True when the retailer's prices are typed into a price sheet rather than collected. */
    isHandEntered: boolean
    /** True when the prices were read from the retailer's own product pages. */
    isFromOwnSite: boolean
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
  inScope: products.inScope,
  scopeReason: products.scopeReason,
  attributesComplete: products.attributesComplete,
  packCount: products.packCount,
  // Guarded: json_extract raises on text that is not JSON, which would take the whole list down with one bad row.
  size: sql<string | null>`case when json_valid(${products.attributes}) then json_extract(${products.attributes}, '$.size.value') end`,
  // Batteries' records (version 1) name no profile.
  profile: sql<string | null>`case when json_valid(${products.attributes}) then json_extract(${products.attributes}, '$.profile') end`,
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
  inScope: boolean | null
  scopeReason: string | null
  attributesComplete: boolean
  packCount: number | null
  size: string | null
  profile: string | null
  priceStatus: PriceStatus | null
  priceCents: number | null
  regularPriceCents: number | null
  isPromo: boolean | null
  promoText: string | null
  availability: Availability | null
  observedAt: number | null
}

const oneOf = <T extends string>(values: readonly T[], value: string | null): T | null => values.find((candidate) => candidate === value) ?? null

const profileOf = (row: RawRow): ProfileId => (row.profile !== null && isProfileId(row.profile) ? row.profile : 'batteries')

const toScope = (row: RawRow, profile: ProfileId): ProductScope | null =>
  row.inScope === null
    ? null
    : {
        inScope: row.inScope,
        reason: profile === 'batteries' ? oneOf(SCOPE_REASONS, row.scopeReason) : row.scopeReason,
        isComplete: row.attributesComplete,
        size: (profile === 'batteries' ? oneOf(SIZES, row.size) : row.size) ?? 'unknown',
        packCount: row.packCount,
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
  profile: profileOf(row),
  scope: toScope(row, profileOf(row)),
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

const scopeCondition = (view: ScopeView) => {
  if (view === 'all') return undefined
  if (view === 'out') return eq(products.inScope, false)
  if (view === 'incomplete') return and(eq(products.inScope, true), eq(products.attributesComplete, false))
  return or(isNull(products.inScope), eq(products.inScope, true))
}

/** A search is plain text: the wildcards of LIKE, and its escape character, stand for themselves. */
const likePattern = (text: string): string => `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`

/** LIKE ignores case for the letters of English, which is all the titles and item numbers hold. The text is bound, never spliced in. */
function wordCondition(word: string) {
  const pattern = likePattern(word)
  return or(
    sql`${products.title} like ${pattern} escape '\\'`,
    sql`${products.externalId} like ${pattern} escape '\\'`,
    sql`${products.modelRaw} like ${pattern} escape '\\'`,
    sql`${products.brandRaw} like ${pattern} escape '\\'`,
  )
}

/**
 * Every word must be found somewhere in the product, in any field and any
 * order: a Home Depot title leaves the brand out, so "duracell aa" finds the
 * brand in one field and the size in another. Only the first words are read.
 */
function searchCondition(query: string) {
  const words = query.split(/\s+/).filter((word) => word !== '').slice(0, DEFAULTS.dashboard.maxSearchWords)
  return and(...words.map(wordCondition))
}

const conditions = (filters: ProductFilters, category: SQL | undefined) =>
  and(
    category,
    filters.query === undefined ? undefined : searchCondition(filters.query),
    scopeCondition(filters.scope ?? 'in'),
    filters.retailerId === undefined ? undefined : eq(products.retailerId, filters.retailerId),
    filters.brand === undefined ? undefined : eq(products.brandRaw, filters.brand),
    filters.priceStatus === undefined ? undefined : eq(priceObservations.priceStatus, filters.priceStatus),
  )

export function loadProductList(executor: Executor, filters: ProductFilters, limit: number): ProductList {
  const category = filters.categoryId === undefined ? undefined : productInCategory(executor, filters.categoryId)
  const count = (where: SQL | undefined): number =>
    executor
      .select({ total: sql<number>`count(*)` })
      .from(products)
      .leftJoin(priceObservations, latestObservation)
      .where(where)
      .get()?.total ?? 0
  const rows = joined(executor)
    .where(conditions(filters, category))
    .orderBy(asc(retailers.name), asc(products.brandRaw), asc(products.title), asc(products.id))
    .limit(limit)
    .all()
  const brands = executor
    .selectDistinct({ brand: products.brandRaw })
    .from(products)
    .where(and(isNotNull(products.brandRaw), category))
    .orderBy(asc(products.brandRaw))
    .all()
  return {
    collected: count(category),
    matching: count(conditions(filters, category)),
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
  const mode = createRetailerRepository(executor).findById(product.retailerId)?.acquireMode
  return {
    ...toRow(row),
    url: product.url,
    upc: product.upc,
    imageUrl: product.imageUrl,
    specifications: raw?.specifications ?? {},
    packQuantity: raw?.pack_quantity ?? null,
    // A record this version cannot read is shown as not normalized; the next normalize job rewrites it.
    attributes: product.attributes === null ? null : readJsonColumn(productAttributesSchema, product.attributes),
    firstSeenAt: product.firstSeenAt,
    lastSeenAt: product.lastSeenAt,
    detailsFetchedAt: product.detailsFetchedAt,
    isHandEntered: mode === 'import',
    isFromOwnSite: mode === 'direct',
    history: createPriceObservationRepository(executor)
      .findCurrentByProduct(productId, historyLimit)
      .map((row) => ({
        ...row,
        needsConfirmation: warnings.hasOpenWarning(row.id),
      })),
  }
}
