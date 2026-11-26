import type { AttributeReading, ProductText } from '@/core/match/adjudication-input'
import { productAttributesSchema, rawAttributesSchema, readJsonColumn } from '@/db/json-columns'
import type { Product } from '@/db/repositories/products'

/** A stored product as the adjudicator is shown it: its own text, and the normalizer's readings with where each was read. */
export function toProductText(product: Product): ProductText {
  const raw = product.rawAttributes === null ? null : readJsonColumn(rawAttributesSchema, product.rawAttributes)
  const stored = product.attributes === null ? null : readJsonColumn(productAttributesSchema, product.attributes)
  const reading = (attribute: Readonly<{ value: string | number | null; source: string }>): AttributeReading => ({ value: attribute.value, source: attribute.source })
  return {
    title: product.title,
    brandRaw: product.brandRaw,
    modelRaw: product.modelRaw,
    specifications: raw?.specifications ?? {},
    normalized:
      stored === null
        ? {}
        : {
            size: reading(stored.size),
            chemistry: reading(stored.chemistry),
            rechargeable: reading(stored.rechargeable),
            pack_count: reading(stored.pack_count),
            brand: reading(stored.brand),
            product_line: reading(stored.product_line),
          },
  }
}
