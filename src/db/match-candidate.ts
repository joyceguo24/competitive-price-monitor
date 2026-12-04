import type { MatchCandidate } from '@/core/match/types'
import { productAttributesSchema, profileOfStoredAttributes, readJsonColumn } from './json-columns'
import type { Product } from './repositories/products'

/**
 * A stored product as the matching rules read it. A product that was never
 * normalized, or whose attribute record cannot be read, has no attributes:
 * only the identifier rules can then pair it.
 */
export function toMatchCandidate(product: Product): MatchCandidate {
  const stored = product.attributes === null ? null : readJsonColumn(productAttributesSchema, product.attributes)
  return {
    id: product.id,
    profile: profileOfStoredAttributes(stored),
    brand: product.brandNorm,
    model: product.modelNorm,
    upc: product.upc,
    isActive: product.status === 'active',
    // Who sells a product is not always stated. Only a product known to be a third party's is left out.
    isThirdParty: product.sellerType === 'third_party',
    inScope: product.inScope === true,
    isComplete: product.attributesComplete,
    attributes:
      stored === null
        ? null
        : {
            size: stored.size.value,
            chemistry: stored.chemistry.value,
            rechargeable: stored.rechargeable.value,
            packCount: stored.pack_count.value,
            isPackAssumed: stored.pack_count.source === 'assumed_single',
            productLine: stored.product_line.value,
            tier: stored.performance_tier,
            hasConflict: stored.attribute_conflict,
          },
  }
}
