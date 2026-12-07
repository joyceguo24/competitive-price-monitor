import { sql } from 'drizzle-orm'
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'
import { products } from './catalog'
import { enumCheck, GOLDEN_LABELS } from './enums'

/**
 * The golden set: pairs labelled by a person, independently of the matching
 * rules, to measure how often the rules are right (design doc 7.6).
 *
 * `golden_sources` holds the products of ours that were drawn for labelling.
 * `golden_labels` holds one row for every candidate a person was shown for
 * one of them, a plain "neither" included: the labelled set is exactly what
 * was on the page when it was saved, whatever the catalogue looks like later.
 */
export const goldenSources = sqliteTable(
  'golden_sources',
  {
    id: integer('id').primaryKey(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id),
    /** Held back: not looked at while the rules are being tuned. */
    isHoldout: integer('is_holdout', { mode: 'boolean' }).notNull(),
    /** When a person finished labelling this product's candidates. Null until then. */
    labelledAt: integer('labelled_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [uniqueIndex('golden_sources_product_unique').on(table.productId)],
)

export const goldenLabels = sqliteTable(
  'golden_labels',
  {
    id: integer('id').primaryKey(),
    /** The self retailer's product. */
    sourceProductId: integer('source_product_id')
      .notNull()
      .references(() => products.id),
    /** The competitor's product. */
    targetProductId: integer('target_product_id')
      .notNull()
      .references(() => products.id),
    label: text('label', { enum: GOLDEN_LABELS }).notNull(),
    /** A pair that looks like a match and is not: kept to check the rules do not fall for it. */
    isHardNegative: integer('is_hard_negative', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('golden_labels_source_target_unique').on(table.sourceProductId, table.targetProductId),
    index('golden_labels_target_idx').on(table.targetProductId),
    enumCheck('golden_labels_label_check', table.label, GOLDEN_LABELS),
    check('golden_labels_distinct_products_check', sql`${table.sourceProductId} <> ${table.targetProductId}`),
    check('golden_labels_hard_negative_check', sql`${table.isHardNegative} = 0 or ${table.label} = 'neither'`),
  ],
)
