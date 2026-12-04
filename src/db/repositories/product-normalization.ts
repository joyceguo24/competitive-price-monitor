import { and, asc, eq, isNull, or } from 'drizzle-orm'
import type { Executor } from '../connection'
import {
  productAttributesSchema,
  serializeJsonColumn,
  type StoredBatteryAttributes,
  type StoredCategoryAttributes,
  type StoredProductAttributes,
} from '../json-columns'
import { products } from '../schema'
import type { Product } from './products'

/**
 * What the normalize job reads and writes on a product (design doc 6). It
 * only ever touches the normalized columns: what was collected (title, brand,
 * model, specification table, last seen) is never changed here.
 */

export type NormalizedColumns = Readonly<{
  /** A battery's record without its version (version 1 is added here), or another profile's, which carries its own (2). */
  attributes: Omit<StoredBatteryAttributes, 'schema_version'> | StoredCategoryAttributes
  attributesVersion: number
  attributesComplete: boolean
  brandNorm: string | null
  modelNorm: string | null
  packCount: number | null
  inScope: boolean
  scopeReason: string | null
}>

/** The normalized columns as they are stored, for comparing with what is on file. */
export type StoredNormalization = Omit<NormalizedColumns, 'attributes'> & Readonly<{ attributes: string }>

const withVersion = (attributes: NormalizedColumns['attributes']): StoredProductAttributes =>
  'profile' in attributes ? attributes : { schema_version: 1, ...attributes }

export const toStoredNormalization = (columns: NormalizedColumns): StoredNormalization => ({
  ...columns,
  attributes: serializeJsonColumn(productAttributesSchema, withVersion(columns.attributes), 'products.attributes'),
})

export const isSameNormalization = (product: Product, stored: StoredNormalization): boolean =>
  product.attributes === stored.attributes &&
  product.attributesVersion === stored.attributesVersion &&
  product.attributesComplete === stored.attributesComplete &&
  product.brandNorm === stored.brandNorm &&
  product.modelNorm === stored.modelNorm &&
  product.packCount === stored.packCount &&
  product.inScope === stored.inScope &&
  product.scopeReason === stored.scopeReason

export function createProductNormalizationRepository(executor: Executor) {
  return {
    /** Every product of the retailer in the category, delisted ones included. A product not yet given a category is included too. */
    findForNormalizing: (retailerId: number, categoryId: number): readonly Product[] =>
      executor
        .select()
        .from(products)
        .where(and(eq(products.retailerId, retailerId), or(eq(products.categoryId, categoryId), isNull(products.categoryId))))
        .orderBy(asc(products.id))
        .all(),

    /**
     * The retailer's products that belong to the category, delisted ones
     * included. A product with no category is left out: it would be matched
     * in every category's run against a different set of products each time.
     */
    findForMatching: (retailerId: number, categoryId: number): readonly Product[] =>
      executor
        .select()
        .from(products)
        .where(and(eq(products.retailerId, retailerId), eq(products.categoryId, categoryId)))
        .orderBy(asc(products.id))
        .all(),

    apply: (productId: number, stored: StoredNormalization, now: number): void => {
      executor
        .update(products)
        .set({ ...stored, updatedAt: now })
        .where(eq(products.id, productId))
        .run()
    },
  }
}

export type ProductNormalizationRepository = ReturnType<typeof createProductNormalizationRepository>
