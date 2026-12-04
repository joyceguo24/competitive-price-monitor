import { and, eq, inArray, sql } from 'drizzle-orm'
import type { Executor } from '../connection'
import { rawAttributesSchema, serializeJsonColumn } from '../json-columns'
import { products } from '../schema'

export type Product = Readonly<typeof products.$inferSelect>

/** What a listing (search) response says about a product. */
export type ListingFields = Readonly<{
  externalId: string
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  imageUrl: string | null
  rating: number | null
  reviewCount: number | null
}>

/** What a detail (product) response says about a product. */
export type DetailFields = ListingFields &
  Readonly<{
    upc: string | null
    rawAttributes: Readonly<{
      source: string
      specifications: Readonly<Record<string, string>>
      pack_quantity: number | null
      store_sku: string | null
      upc_raw: string | null
    }>
  }>

/** What one row of a hand-entered price sheet says about a product. */
export type SheetFields = Readonly<{
  externalId: string
  title: string
  url: string
  brandRaw: string | null
  modelRaw: string | null
  upc: string | null
  /** True for a made-up development row. */
  isSimulated: boolean
}>

export type ProductScope = Readonly<{ retailerId: number; categoryId: number | null }>

/**
 * The category a product listed again belongs to. It keeps the one that first
 * collected it, unless that category set it aside: then it moves to the one
 * listing it now, whose profile may compare it. A tool battery found by the
 * battery search, which batteries leave out, belongs with power tools once
 * their search finds it. A product no profile compares may move each time;
 * nothing is compared for it either way.
 */
const categoryOnListing = (existing: Product, scope: ProductScope): number | null =>
  existing.categoryId === null || (existing.inScope === false && scope.categoryId !== null) ? scope.categoryId : existing.categoryId

const SQLITE_MAX_VARIABLES = 500

/** Splits a list so no single statement binds more values than SQLite accepts. */
const chunksOf = <T>(values: readonly T[]): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(values.length / SQLITE_MAX_VARIABLES) }, (_, index) =>
    values.slice(index * SQLITE_MAX_VARIABLES, (index + 1) * SQLITE_MAX_VARIABLES),
  )

/**
 * Products are merged, not overwritten (design doc 4.2): a detail value
 * outranks a listing value, and a listing never blanks a field that detail
 * data filled. `first_seen_at` is never updated.
 */
const BPS = 10_000

export function createProductRepository(executor: Executor) {
  const findByExternalId = (retailerId: number, externalId: string): Product | null =>
    executor
      .select()
      .from(products)
      .where(and(eq(products.retailerId, retailerId), eq(products.externalId, externalId)))
      .get() ?? null

  /** With detail data on file the listing only fills gaps; without it the listing is all we know. */
  const mergeListing = (existing: Product, fields: ListingFields) => {
    if (existing.detailsFetchedAt === null) {
      return {
        title: fields.title,
        url: fields.url,
        brandRaw: fields.brandRaw,
        modelRaw: fields.modelRaw,
        imageUrl: fields.imageUrl,
        rating: fields.rating,
        reviewCount: fields.reviewCount,
      }
    }
    return {
      title: existing.title,
      url: existing.url,
      brandRaw: existing.brandRaw ?? fields.brandRaw,
      modelRaw: existing.modelRaw ?? fields.modelRaw,
      imageUrl: existing.imageUrl ?? fields.imageUrl,
      rating: existing.rating ?? fields.rating,
      reviewCount: existing.reviewCount ?? fields.reviewCount,
    }
  }

  return Object.freeze({
    findById: (id: number): Product | null => executor.select().from(products).where(eq(products.id, id)).get() ?? null,

    findByExternalId,

    findByExternalIds: (retailerId: number, externalIds: readonly string[]): readonly Product[] =>
      chunksOf(externalIds).flatMap((chunk) =>
        executor
          .select()
          .from(products)
          .where(and(eq(products.retailerId, retailerId), inArray(products.externalId, [...chunk])))
          .all(),
      ),

    /** Inserts a product first seen in a listing, or merges the listing into what is known. Seeing it makes it active. */
    upsertFromListing: (scope: ProductScope, fields: ListingFields, seenAt: number): Product => {
      const existing = findByExternalId(scope.retailerId, fields.externalId)
      // A listing older than what is on file (an earlier run parsed again) changes nothing.
      if (existing !== null && seenAt < existing.lastSeenAt) return existing
      if (existing === null) {
        return executor
          .insert(products)
          .values({
            ...fields,
            ...scope,
            listingTitle: fields.title,
            firstSeenAt: seenAt,
            lastSeenAt: seenAt,
            createdAt: seenAt,
            updatedAt: seenAt,
          })
          .returning()
          .get()
      }
      return executor
        .update(products)
        .set({
          ...mergeListing(existing, fields),
          listingTitle: fields.title,
          categoryId: categoryOnListing(existing, scope),
          // Only a sighting newer than the last one revives a delisted product: the
          // run it was last seen in, parsed again, says nothing new.
          status: seenAt > existing.lastSeenAt ? 'active' : existing.status,
          lastSeenAt: Math.max(existing.lastSeenAt, seenAt),
          updatedAt: Math.max(existing.updatedAt, seenAt),
        })
        .where(eq(products.id, existing.id))
        .returning()
        .get()
    },

    /**
     * Inserts a product first named in a price sheet, or brings it up to date.
     * The sheet is all that is known about such a product, so its title and
     * link win; an empty cell never blanks a brand, model or barcode already
     * on file. A row older than what is on file changes only when the product
     * was first seen. `seenAt` is the row's date; `now` is when this is written.
     */
    upsertFromSheet: (scope: ProductScope, fields: SheetFields, seenAt: number, now: number): Product => {
      const existing = findByExternalId(scope.retailerId, fields.externalId)
      if (existing === null) {
        return executor
          .insert(products)
          .values({ ...fields, ...scope, listingTitle: fields.title, firstSeenAt: seenAt, lastSeenAt: seenAt, createdAt: now, updatedAt: now })
          .returning()
          .get()
      }
      if (seenAt < existing.lastSeenAt) {
        if (seenAt >= existing.firstSeenAt) return existing
        return executor
          .update(products)
          .set({ firstSeenAt: seenAt, categoryId: existing.categoryId ?? scope.categoryId, updatedAt: now })
          .where(eq(products.id, existing.id))
          .returning()
          .get()
      }
      return executor
        .update(products)
        .set({
          title: fields.title,
          listingTitle: fields.title,
          url: fields.url,
          brandRaw: fields.brandRaw ?? existing.brandRaw,
          modelRaw: fields.modelRaw ?? existing.modelRaw,
          upc: fields.upc ?? existing.upc,
          categoryId: existing.categoryId ?? scope.categoryId,
          status: seenAt > existing.lastSeenAt ? 'active' : existing.status,
          lastSeenAt: seenAt,
          updatedAt: now,
        })
        .where(eq(products.id, existing.id))
        .returning()
        .get()
    },

    /** How many products of a retailer are on file. */
    countByRetailer: (retailerId: number): number =>
      executor.select({ count: sql<number>`count(*)` }).from(products).where(eq(products.retailerId, retailerId)).get()?.count ?? 0,

    /** How many products of a retailer are real, and how many are made-up development rows. */
    countBySimulated: (retailerId: number): Readonly<{ real: number; simulated: number }> => {
      const rows = executor
        .select({ isSimulated: products.isSimulated, count: sql<number>`count(*)` })
        .from(products)
        .where(eq(products.retailerId, retailerId))
        .groupBy(products.isSimulated)
        .all()
      const countOf = (isSimulated: boolean): number => rows.find((row) => row.isSimulated === isSimulated)?.count ?? 0
      return { real: countOf(false), simulated: countOf(true) }
    },

    /**
     * Writes what a detail response says. Fields only a product call supplies
     * (title, link, barcode, attributes) are replaced, even with null, so a
     * newer parser's reading of the same response wins.
     */
    applyDetail: (scope: ProductScope, fields: DetailFields, fetchedAt: number): Product => {
      const { externalId, rawAttributes, ...columns } = fields
      const detail = {
        ...columns,
        rawAttributes: serializeJsonColumn(rawAttributesSchema, { schema_version: 1, ...rawAttributes }, 'products.raw_attributes'),
        detailsFetchedAt: fetchedAt,
      }
      const existing = findByExternalId(scope.retailerId, externalId)
      if (existing === null) {
        return executor
          .insert(products)
          .values({ ...detail, ...scope, externalId, firstSeenAt: fetchedAt, lastSeenAt: fetchedAt, createdAt: fetchedAt, updatedAt: fetchedAt })
          .returning()
          .get()
      }
      // A product call older than the one on file (an earlier run parsed again) changes nothing.
      if (existing.detailsFetchedAt !== null && fetchedAt < existing.detailsFetchedAt) return existing
      // Where a listing can supply the field too, a product call without it does not blank it.
      const kept = {
        brandRaw: detail.brandRaw ?? existing.brandRaw,
        modelRaw: detail.modelRaw ?? existing.modelRaw,
        imageUrl: detail.imageUrl ?? existing.imageUrl,
        rating: detail.rating ?? existing.rating,
        reviewCount: detail.reviewCount ?? existing.reviewCount,
      }
      return executor
        .update(products)
        .set({ ...detail, ...kept, updatedAt: Math.max(existing.updatedAt, fetchedAt) })
        .where(eq(products.id, existing.id))
        .returning()
        .get()
    },

    /**
     * Marks as delisted every active product of these categories whose item
     * number is not among the ones seen and that was first seen early enough
     * to have been looked for in both searches. If that would be more than
     * the allowed share of the active products, something is wrong with the
     * search and nothing is delisted: the count comes back as `held`.
     */
    delistAbsent: (retailerId: number, categoryIds: readonly number[], rule: DelistRule, now: number): DelistOutcome => {
      const active = executor
        .select({ id: products.id, externalId: products.externalId, firstSeenAt: products.firstSeenAt })
        .from(products)
        .where(and(eq(products.retailerId, retailerId), inArray(products.categoryId, [...categoryIds]), eq(products.status, 'active')))
        .all()
      const absent = active
        .filter((product) => !rule.seen.has(product.externalId) && product.firstSeenAt <= rule.firstSeenBy)
        .map((product) => product.id)
      if (absent.length * BPS > active.length * rule.maxShareBps) return { delisted: 0, held: absent.length }
      chunksOf(absent).forEach((ids) => {
        executor
          .update(products)
          .set({ status: 'delisted', updatedAt: now })
          .where(inArray(products.id, [...ids]))
          .run()
      })
      return { delisted: absent.length, held: 0 }
    },
  })
}

export type DelistRule = Readonly<{
  /** Item numbers seen in either of the two searches. */
  seen: ReadonlySet<string>
  /** Only products first seen at or before this time were on file for both searches. */
  firstSeenBy: number
  maxShareBps: number
}>

export type DelistOutcome = Readonly<{ delisted: number; held: number }>

export type ProductRepository = ReturnType<typeof createProductRepository>
