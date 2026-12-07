import type { AttributeSource, PerformanceTier } from '@/core/normalize/types'
import { canonicalizeText } from '@/core/text/text'
import { isBatteryKind } from './vocabulary'

/**
 * The tool brands and the product lines of the two this category compares.
 * A line is the maker's battery platform and grade: one line holds many
 * tools, so it never says two products are one item (`lineIdentifiesItem`).
 *
 * A tier is set only where the maker ranks the line itself: FUEL above the
 * plain M18 and M12, XR and FLEXVOLT above the plain 20V MAX, and Milwaukee's
 * HIGH OUTPUT and FORGE packs above its XC and CP packs. ATOMIC, POWERSTACK
 * and XTREME are compact or battery lines DeWalt does not rank against the
 * others, so their tier is `unknown`.
 */

type ToolLine = Readonly<{ key: string; tier: PerformanceTier; pattern: RegExp; batteryOnly: boolean }>
type ToolBrand = Readonly<{ key: string; aliases: readonly string[]; lines: readonly ToolLine[] }>

/** `batteryOnly`: a line of battery packs, which names the line of a pack or starter kit only. On a tool it names the battery in the box. */
const line = (key: string, tier: PerformanceTier, pattern: RegExp, batteryOnly = false): ToolLine => ({ key, tier, pattern, batteryOnly })
const brand = (key: string, names: readonly string[], lines: readonly ToolLine[] = []): ToolBrand => ({ key, aliases: names.map(canonicalizeText), lines })

/** Most specific first. A FUEL tool's title can name FUEL after the platform ("M18 8 in. FUEL HATCHET"). */
const MILWAUKEE_LINES: readonly ToolLine[] = [
  line('mx_fuel', 'premium', /\bmx fuel\b/),
  line('m18_fuel', 'premium', /\bm18 fuel\b/),
  line('m12_fuel', 'premium', /\bm12 fuel\b/),
  line('m18_fuel', 'premium', /\bm18\b.*\bfuel\b/),
  line('m12_fuel', 'premium', /\bm12\b.*\bfuel\b/),
  line('m18_forge', 'premium', /\bm18\b.*\bforge\b/, true),
  line('m18_high_output', 'premium', /\bm18\b.*\bhigh output\b/, true),
  line('m12_high_output', 'premium', /\bm12\b.*\bhigh output\b/, true),
  line('m18', 'standard', /\bm18\b/),
  line('m12', 'standard', /\bm12\b/),
]

/**
 * 60V MAX and 120V MAX are FLEXVOLT. "FLEXVOLT ADVANTAGE" is a 20V MAX tool
 * that runs harder on a FLEXVOLT pack, so it does not name the line. A
 * charger for 12V and 20V MAX packs is read as 20V MAX, the larger platform.
 */
const DEWALT_LINES: readonly ToolLine[] = [
  line('flexvolt', 'premium', /\bflexvolt\b(?! advantage)|\b(?:60|120) ?v(?:olts?)? max\b/),
  line('20v_max_atomic', 'unknown', /\batomic\b/),
  line('20v_max_xr', 'premium', /\bxr\b/),
  line('powerstack', 'unknown', /\bpowerstack\b/, true),
  line('12v_max_xtreme', 'unknown', /\bxtreme\b/),
  line('20v_max', 'standard', /\b20 ?v(?:olts?)?\b/),
  line('12v_max', 'standard', /\b12 ?v(?:olts?)?\b/),
]

/** The two brands compared, and the other cordless-tool brands Home Depot and Fleet Farm sell, so a search's stray results read as known brands. */
export const TOOL_BRANDS: readonly ToolBrand[] = [
  brand('milwaukee', ['Milwaukee', 'Milwaukee Tool', 'Milwaukee Electric Tool'], MILWAUKEE_LINES),
  brand('dewalt', ['DEWALT', 'De Walt'], DEWALT_LINES),
  brand('makita', ['Makita']),
  brand('ryobi', ['RYOBI']),
  brand('ridgid', ['RIDGID']),
  brand('bosch', ['Bosch']),
  brand('craftsman', ['CRAFTSMAN']),
  brand('black-decker', ['BLACK+DECKER', 'Black & Decker', 'Black and Decker', 'Black Decker']),
  brand('porter-cable', ['PORTER-CABLE', 'Porter Cable']),
  brand('metabo-hpt', ['Metabo HPT', 'Metabo']),
  brand('skil', ['SKIL']),
  brand('worx', ['WORX']),
]

const BRAND_BY_ALIAS: ReadonlyMap<string, ToolBrand> = new Map(TOOL_BRANDS.flatMap((entry) => entry.aliases.map((alias) => [alias, entry] as const)))
const BRAND_BY_KEY: ReadonlyMap<string, ToolBrand> = new Map(TOOL_BRANDS.map((entry) => [entry.key, entry] as const))

/** What a retailer writes in the brand field when it names no brand. */
const NO_BRAND_WORDS: ReadonlySet<string> = new Set(['unbranded'])

export type BrandFound = Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>

const brandOpeningTitle = (title: string): ToolBrand | null => {
  const canonical = canonicalizeText(title)
  return TOOL_BRANDS.find((entry) => entry.aliases.some((alias) => canonical === alias || canonical.startsWith(`${alias} `))) ?? null
}

/**
 * The brand field first; without one, a known brand that opens the title.
 * A brand named later is usually the tool a part fits ("Battery for
 * Milwaukee M18"), so it is not read.
 */
export function resolveToolBrand(brandRaw: string | null, title: string): BrandFound {
  const given = canonicalizeText(brandRaw ?? '')
  if (given !== '' && !NO_BRAND_WORDS.has(given)) {
    const known = BRAND_BY_ALIAS.get(given)
    return known === undefined ? { value: given, source: 'structured_data', is_known: false } : { value: known.key, source: 'structured_data', is_known: true }
  }
  const opening = brandOpeningTitle(title)
  return opening === null ? { value: null, source: 'none', is_known: false } : { value: opening.key, source: 'title', is_known: true }
}

/** Whether the dictionary lists any line for the brand: only then is a product of it without a line worth counting. */
export const toolBrandHasLines = (brandKey: string | null): boolean => brandKey !== null && (BRAND_BY_KEY.get(brandKey)?.lines.length ?? 0) > 0

export type LineFound = Readonly<{ key: string; tier: PerformanceTier }>

/** The brand's line named in the title's words, for a product of the given kind. */
export function resolveToolLine(brandKey: string | null, words: string, kind: string): LineFound | null {
  const lines = brandKey === null ? undefined : BRAND_BY_KEY.get(brandKey)?.lines
  const found = lines?.find((entry) => (!entry.batteryOnly || isBatteryKind(kind)) && entry.pattern.test(words))
  return found === undefined ? null : { key: found.key, tier: found.tier }
}
