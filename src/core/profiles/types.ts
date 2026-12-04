import type { Attribute, AttributeSource, NormalizeInput, PerformanceTier } from '../normalize/types'
import type { CatalogPage } from '../sources/fleetfarm-catalog'

/**
 * A category profile: what the pipeline needs to know to compare one kind of
 * product (design doc 6 and 7, generalized from batteries on 4 December 2026).
 * A root category names its profile in `categories.matching_profile`; every
 * product collected under it is read, matched, grouped and labelled by it.
 *
 * Every profile writes the same attribute record (`products.attributes`), so
 * matching, comparing and pricing work unchanged. Matching reads three keys of
 * it, kept under the names batteries gave them: `size`, `chemistry` and
 * `rechargeable`. Two products are compared only when all three are known and
 * equal, and the pack count turns a pack price into a price per unit. Each
 * profile says what its three keys mean (its labels) and which values they
 * take (its vocabulary):
 *
 * | profile     | size                 | chemistry              | rechargeable          | unit  |
 * |-------------|----------------------|------------------------|-----------------------|-------|
 * | batteries   | cell size (AA)       | chemistry (alkaline)   | rechargeable (no)     | cell  |
 * | trash_bags  | capacity (13_gal)    | bag type (kitchen)     | closure (drawstring)  | bag   |
 * | light_bulbs | shape and base       | brightness (60w)       | light colour (2700k)  | bulb  |
 * | power_tools | tool (drill_driver)  | voltage class (18_20v) | kit or bare tool      | item  |
 */

export const PROFILE_IDS = ['batteries', 'trash_bags', 'light_bulbs', 'power_tools'] as const
export type ProfileId = (typeof PROFILE_IDS)[number]

/** The profiles beyond batteries: they share one attribute schema (version 2). Batteries keep version 1, unchanged. */
export const CATEGORY_PROFILE_IDS = ['trash_bags', 'light_bulbs', 'power_tools'] as const
export type CategoryProfileId = (typeof CATEGORY_PROFILE_IDS)[number]

export const isProfileId = (value: string): value is ProfileId => (PROFILE_IDS as readonly string[]).includes(value)

/** The three keys matching reads. */
export const SLOT_NAMES = ['size', 'chemistry', 'rechargeable'] as const
export type SlotName = (typeof SLOT_NAMES)[number]

/** The value of a key that could not be read. Shared with batteries: nothing downstream guesses. */
export const UNKNOWN = 'unknown'

/**
 * The attribute record of a product of a profile other than batteries
 * (`schema_version: 2`). Keys are snake_case like every JSON column. Values of
 * the three keys come from the profile's vocabulary, or `unknown`.
 */
export type CategoryAttributes = Readonly<{
  schema_version: 2
  profile: CategoryProfileId
  size: Attribute<string>
  chemistry: Attribute<string>
  rechargeable: Attribute<string>
  /** Units per sellable pack (bags, bulbs, tools or battery packs). Null is unknown. */
  pack_count: Attribute<number | null>
  /** The dictionary key of a known brand, or the cleaned-up text of one the dictionary lacks. */
  brand: Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>
  product_line: Readonly<{ value: string | null; source: AttributeSource }>
  performance_tier: PerformanceTier
  /** Batteries only: always null here, kept so every record has the same keys. */
  capacity_mah: Readonly<{ value: null; source: 'none' }>
  /** A pack of several kinds (an assortment of sizes, a set of different tools sold as one). */
  is_multi_size: boolean
  /** True when the size, chemistry, rechargeable key or pack count has a conflict: any match involving the product goes to review. */
  attribute_conflict: boolean
  /** Facts shown on the product's page that matching does not read (lumens, amp-hours, scent), keyed by the profile's detail names. */
  details: Readonly<Record<string, string>>
}>

/** What a profile's normalizer returns: the record, and copies of some of its values kept as columns. */
export type CategoryNormalized = Readonly<{
  attributes: CategoryAttributes
  brandNorm: string | null
  modelNorm: string | null
  packCount: number | null
  inScope: boolean
  /** One of the profile's scope reasons, or null when the product is compared. */
  scopeReason: string | null
  /** The three keys and the pack count are all known. */
  attributesComplete: boolean
}>

export type ProfileLabels = Readonly<{
  /** The category's name, as a heading says it: "Trash bags". */
  name: string
  /** One unit of a pack, and several: "bag" and "bags". */
  unit: string
  units: string
  /** The names of the three keys: "Capacity", "Bag type", "Closure". */
  slots: Readonly<Record<SlotName, string>>
  /** The words for a value of a key: "13 gal", "Kitchen", "Drawstring". `unknown` reads "Unknown". */
  value: (slot: SlotName, value: string) => string
  /** Why a product of this profile is not compared, in words. */
  scopeReason: (reason: string) => string
  /** The name of a detail key: "Lumens". */
  detail: (key: string) => string
  /**
   * What the overview's groups are, for a sentence ("by bag type"), a list ("All bag types") and the filter's
   * landmark ("Bag types"). Left out, they are called groups.
   */
  groupWords?: Readonly<{ noun: string; plural: string; landmark: string }>
}>

/** A group of the Compare page's overview: the batteries' sizes, the bags' types. */
export type ProfileGroup = Readonly<{ key: string; label: string }>

export type ProfileDefinition = Readonly<{
  id: CategoryProfileId
  /** The version of this profile's normalizer. A product read by an older version is read again. */
  version: number
  /**
   * Whether a Fleet Farm product page, by its address, is one of this category's. Read from the sitemap,
   * before any page is fetched: wide on purpose, since a page that is not one costs one request and is set
   * aside by the normalizer's scope rules, while a page missed here is never collected.
   */
  isFleetFarmPage: (page: CatalogPage) => boolean
  normalize: (input: NormalizeInput) => CategoryNormalized
  labels: ProfileLabels
  /**
   * Whether the profile's dictionary lists product lines for a brand: only then does a product of that brand
   * without a line count as "without a known product line" in a run's report. Left out, no brand has lines.
   */
  brandHasLines?: (brandKey: string | null) => boolean
  /** The overview's groups, in display order. */
  groups: readonly ProfileGroup[]
  /** The group a product belongs to, from its attributes; null for none. */
  groupOf: (attributes: CategoryAttributes) => string | null
  /**
   * Whether one brand's product line, with all three keys and the pack count
   * equal, names one item. True for trash bags and bulbs (a Glad ForceFlex 13
   * gallon drawstring 40-count is one product). False for power tools: one
   * line holds many tools of a kind, so only a barcode or the model number
   * says two are the same item, and the attributes make at most a comparable.
   */
  lineIdentifiesItem: boolean
}>
