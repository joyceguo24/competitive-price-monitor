/**
 * The typed attribute record of a product (design doc 6.1). Every value is
 * from a closed vocabulary, and "unknown" is a valid value: nothing downstream
 * guesses. The record is stored as JSON, so its keys are snake_case like the
 * other JSON columns.
 */

/** The consumer sizes this category compares. A size outside this list is `other`. */
export const KNOWN_SIZES = [
  'AA',
  'AAA',
  'AAAA',
  'C',
  'D',
  '9V',
  'N',
  'CR2032',
  'CR2025',
  'CR2016',
  'CR2450',
  'CR1632',
  'CR1620',
  'CR1616',
  'CR1220',
  'CR1216',
  'CR2',
  'CR123A',
  'LR44',
  'SR44',
  // Silver oxide watch cells, by their IEC names: Energizer sells them as 364, 377, 379, 389 and 392.
  'SR621',
  'SR626',
  'SR521',
  'SR1130',
  'SR41',
  '23A',
] as const
export type KnownSize = (typeof KNOWN_SIZES)[number]
/** `multiple` is an assortment of several sizes; `other` is one size outside the vocabulary. */
export const SIZES = [...KNOWN_SIZES, 'multiple', 'other', 'unknown'] as const
export type Size = (typeof SIZES)[number]

export const KNOWN_CHEMISTRIES = ['alkaline', 'lithium_primary', 'nimh', 'li_ion', 'zinc_carbon', 'silver_oxide', 'zinc_air'] as const
export type KnownChemistry = (typeof KNOWN_CHEMISTRIES)[number]
export const CHEMISTRIES = [...KNOWN_CHEMISTRIES, 'unknown'] as const
export type Chemistry = (typeof CHEMISTRIES)[number]

export const RECHARGEABLE_VALUES = ['yes', 'no', 'unknown'] as const
export type Rechargeable = (typeof RECHARGEABLE_VALUES)[number]

export const PERFORMANCE_TIERS = ['economy', 'standard', 'premium', 'unknown'] as const
export type PerformanceTier = (typeof PERFORMANCE_TIERS)[number]

/**
 * Where a value was read, highest precedence first. `spec_table` is the
 * retailer's specification table; `structured_data` is a typed field beside
 * it (pack quantity, brand); `title` is parsed text. The rest are inferences
 * that only fill a gap: a size code that fixes the chemistry (CR is lithium),
 * a manufacturer model number, the product line, and the chemistry (an
 * alkaline cell is not rechargeable). `assumed_single` marks a pack count of
 * one that no source stated.
 */
export const ATTRIBUTE_SOURCES = [
  'spec_table',
  'structured_data',
  'title',
  'size_code',
  'model_decode',
  'product_line',
  'chemistry',
  'assumed_single',
  'none',
] as const
export type AttributeSource = (typeof ATTRIBUTE_SOURCES)[number]

/** Why a product is not compared (design doc 6.3). Only positive reasons: a product is in scope unless one applies. */
export const SCOPE_REASONS = [
  'charger',
  'bundle',
  'accessory',
  'device',
  'power_tool_pack',
  'vehicle_battery',
  'device_pack',
  'multi_size',
  'size_outside_vocabulary',
] as const
export type ScopeReason = (typeof SCOPE_REASONS)[number]

/** A lower-precedence source that disagreed with the value that was kept. */
export type Disagreement<T> = Readonly<{ value: T; source: AttributeSource }>

export type Attribute<T> = Readonly<{
  value: T
  source: AttributeSource
  /** Set when another source gave a different value. The higher-precedence value is the one kept. */
  conflict: Disagreement<T> | null
}>

export type ProductAttributes = Readonly<{
  size: Attribute<Size>
  chemistry: Attribute<Chemistry>
  rechargeable: Attribute<Rechargeable>
  /** Cells per sellable unit. Null is unknown. */
  pack_count: Attribute<number | null>
  /** The dictionary key of a known brand, or the cleaned-up text of one the dictionary lacks. */
  brand: Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>
  product_line: Readonly<{ value: string | null; source: AttributeSource }>
  performance_tier: PerformanceTier
  /** Rechargeable cells only. */
  capacity_mah: Readonly<{ value: number | null; source: AttributeSource }>
  is_multi_size: boolean
  /** True when size, chemistry or pack count has a conflict: any match involving the product goes to review. */
  attribute_conflict: boolean
}>

/** What the normalizer reads. No network, no clock: the same input always gives the same record. */
export type NormalizeInput = Readonly<{
  title: string
  brandRaw: string | null
  modelRaw: string | null
  /** The retailer's specification table, in its own words, or null when none was fetched. */
  specifications: Readonly<Record<string, string>> | null
  /** A typed pack quantity given beside the specification table. */
  packQuantity: number | null
}>

export type NormalizedProduct = Readonly<{
  attributes: ProductAttributes
  /** Copies of values inside `attributes`, kept as columns for joins and filters. */
  brandNorm: string | null
  modelNorm: string | null
  packCount: number | null
  inScope: boolean
  scopeReason: ScopeReason | null
  /** Size, chemistry, rechargeable and pack count are all known. */
  attributesComplete: boolean
}>
