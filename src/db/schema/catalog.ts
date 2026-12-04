import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { ACQUIRE_MODES, enumCheck, PRODUCT_STATUSES, RETAILER_ROLES, SELLER_TYPES, wholeNumbers } from './enums'

/** Epoch milliseconds, UTC (design doc 4.1). */
export const timestamps = {
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}

export const retailers = sqliteTable(
  'retailers',
  {
    id: integer('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    baseUrl: text('base_url').notNull(),
    role: text('role', { enum: RETAILER_ROLES }).notNull(),
    /** JSON: hosts our own code may call for this retailer. */
    allowedHosts: text('allowed_hosts').notNull(),
    storeId: text('store_id'),
    storeZip: text('store_zip'),
    acquireMode: text('acquire_mode', { enum: ACQUIRE_MODES }).notNull(),
    /** JSON: call pacing. Null for hand-entered imports. */
    pacing: text('pacing'),
    blockedUntil: integer('blocked_until'),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('retailers_slug_unique').on(table.slug),
    enumCheck('retailers_role_check', table.role, RETAILER_ROLES),
    enumCheck('retailers_acquire_mode_check', table.acquireMode, ACQUIRE_MODES),
  ],
)

export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    parentId: integer('parent_id').references((): AnySQLiteColumn => categories.id),
    matchingProfile: text('matching_profile').notNull(),
    priority: integer('priority').notNull().default(0),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('categories_slug_unique').on(table.slug),
    check('categories_not_own_parent_check', sql`${table.parentId} is null or ${table.parentId} <> ${table.id}`),
  ],
)

export const retailerCategories = sqliteTable(
  'retailer_categories',
  {
    id: integer('id').primaryKey(),
    retailerId: integer('retailer_id')
      .notNull()
      .references(() => retailers.id),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id),
    /** A query specification for an API source, or an import location. */
    entryUrl: text('entry_url').notNull(),
    label: text('label').notNull(),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  },
  // One entry may serve several categories: Fleet Farm's sitemap lists every category's pages, each picked out by its profile.
  (table) => [uniqueIndex('retailer_categories_retailer_category_entry_unique').on(table.retailerId, table.categoryId, table.entryUrl)],
)

export const products = sqliteTable(
  'products',
  {
    id: integer('id').primaryKey(),
    retailerId: integer('retailer_id')
      .notNull()
      .references(() => retailers.id),
    /** The retailer's stable item id. Text: leading zeros are significant. */
    externalId: text('external_id').notNull(),
    categoryId: integer('category_id').references(() => categories.id),
    url: text('url').notNull(),
    title: text('title').notNull(),
    listingTitle: text('listing_title'),
    brandRaw: text('brand_raw'),
    modelRaw: text('model_raw'),
    /** GTIN-14 text. */
    upc: text('upc'),
    imageUrl: text('image_url'),
    sellerType: text('seller_type', { enum: SELLER_TYPES }).notNull().default('unknown'),
    rawAttributes: text('raw_attributes'),
    attributes: text('attributes'),
    attributesVersion: integer('attributes_version'),
    attributesComplete: integer('attributes_complete', { mode: 'boolean' }).notNull().default(false),
    brandNorm: text('brand_norm'),
    modelNorm: text('model_norm'),
    packCount: integer('pack_count'),
    inScope: integer('in_scope', { mode: 'boolean' }),
    scopeReason: text('scope_reason'),
    /** True for made-up development rows (item numbers starting SIM-). Never mixed into real results unlabelled. */
    isSimulated: integer('is_simulated', { mode: 'boolean' }).notNull().default(false),
    rating: real('rating'),
    reviewCount: integer('review_count'),
    status: text('status', { enum: PRODUCT_STATUSES }).notNull().default('active'),
    firstSeenAt: integer('first_seen_at').notNull(),
    lastSeenAt: integer('last_seen_at').notNull(),
    detailsFetchedAt: integer('details_fetched_at'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('products_retailer_external_unique').on(table.retailerId, table.externalId),
    index('products_retailer_category_scope_idx').on(table.retailerId, table.categoryId, table.inScope),
    index('products_brand_model_idx').on(table.brandNorm, table.modelNorm),
    index('products_upc_idx').on(table.upc),
    enumCheck('products_seller_type_check', table.sellerType, SELLER_TYPES),
    enumCheck('products_status_check', table.status, PRODUCT_STATUSES),
    check('products_pack_count_check', sql`${table.packCount} is null or ${table.packCount} > 0`),
    check('products_whole_numbers_check', wholeNumbers(table.packCount, table.reviewCount)),
    check(
      'products_upc_gtin14_check',
      sql`${table.upc} is null or (length(${table.upc}) = 14 and ${table.upc} not glob '*[^0-9]*')`,
    ),
  ],
)
