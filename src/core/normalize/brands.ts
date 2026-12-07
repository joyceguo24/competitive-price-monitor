import { canonicalizeText } from '../text/text'
import type { AttributeSource, KnownChemistry, PerformanceTier } from './types'

/**
 * The brand and product-line dictionaries (design doc 6.1), curated from the
 * titles collected so far. A brand the dictionary lacks is kept and marked
 * unknown, and the normalize job counts those so they can be added here.
 *
 * A tier is a property of a line and a judgment: it is set only where the
 * maker positions the line itself (Optimum above Coppertop). Everything else
 * is `unknown`. Changing anything in this file changes results, so bump
 * `NORMALIZER_VERSION` with it.
 */

export type ProductLine = Readonly<{
  key: string
  /** Spellings as they appear in titles, canonical text. */
  aliases: readonly string[]
  tier: PerformanceTier
  /** The chemistry every product of the line has, when the line fixes it. */
  chemistry: KnownChemistry | null
}>

export type Brand = Readonly<{
  key: string
  name: string
  /** Spellings of the brand, canonical text. */
  aliases: readonly string[]
  lines: readonly ProductLine[]
}>

const line = (key: string, aliases: readonly string[], tier: PerformanceTier, chemistry: KnownChemistry | null): ProductLine => ({
  key,
  aliases,
  tier,
  chemistry,
})

const brand = (key: string, name: string, lines: readonly ProductLine[] = [], extraAliases: readonly string[] = []): Brand => ({
  key,
  name,
  aliases: [canonicalizeText(name), ...extraAliases],
  lines,
})

export const BRANDS: readonly Brand[] = [
  brand('energizer', 'Energizer', [
    line('ultimate-lithium', ['ultimate lithium', 'ultimate'], 'premium', 'lithium_primary'),
    line('recharge-power-plus', ['recharge power plus', 'power plus'], 'standard', 'nimh'),
    line('recharge-universal', ['recharge universal'], 'standard', 'nimh'),
    // Listed before MAX: MAX Plus is sold above it, and a title naming it names MAX as well.
    line('max-plus', ['max plus', 'max-plus', 'max+'], 'premium', 'alkaline'),
    line('max', ['max'], 'standard', 'alkaline'),
  ]),
  brand('duracell', 'Duracell', [
    line('optimum', ['optimum'], 'premium', 'alkaline'),
    line('coppertop', ['coppertop'], 'standard', 'alkaline'),
    // Duracell sells its NiMH cells as "Duracell Rechargeable" (Fleet Farm's description: "pre-charged NiMH batteries").
    line('rechargeable', ['rechargeable'], 'unknown', 'nimh'),
  ]),
  brand('rayovac', 'Rayovac', [line('fusion', ['fusion'], 'premium', 'alkaline'), line('high-energy', ['high energy'], 'standard', 'alkaline')]),
  brand('panasonic', 'Panasonic', [
    line('eneloop-pro', ['eneloop pro'], 'premium', 'nimh'),
    line('eneloop', ['eneloop'], 'standard', 'nimh'),
    line('platinum-power', ['platinum power'], 'unknown', 'alkaline'),
  ]),
  brand('acdelco', 'ACDelco', [line('super-alkaline', ['super alkaline'], 'unknown', 'alkaline')]),
  brand('coast', 'Coast', [line('zithion-x', ['zithion-x'], 'unknown', 'li_ion')]),
  brand('hdx', 'HDX'),
  brand('gogreen-power', 'GoGreen Power'),
  brand('kidde', 'Kidde'),
  brand('impecca', 'Impecca'),
  brand('dorcy', 'Dorcy'),
  brand('zurn', 'Zurn'),
  brand('renata', 'Renata'),
  brand('lumabase', 'LUMABASE'),
  brand('panther-vision', 'Panther Vision'),
  brand('mighty-max-battery', 'Mighty Max Battery', [], ['mighty max']),
  brand('upg', 'UPG'),
  brand('milwaukee', 'Milwaukee'),
  brand('motorola', 'Motorola'),
  brand('echo', 'ECHO'),
  brand('kenwood', 'KENWOOD'),
  brand('klein-tools', 'Klein Tools'),
  brand('ring', 'Ring'),
  brand('skyshalo', 'SKYSHALO'),
  brand('tzumi', 'Tzumi'),
  brand('eggtronic', 'Eggtronic'),
  brand('alpine-corporation', 'Alpine Corporation'),
  brand('nature-power', 'NATURE POWER'),
  brand('kisae', 'KISAE'),
  brand('actionheat', 'ACTIONHEAT'),
  brand('yichuhaoxi', 'Yichuhaoxi'),
  // Sold by Fleet Farm (4 December 2026). Powermax is Fleet Farm's own brand; Gold is Eveready's alkaline line.
  brand('eveready', 'Eveready', [line('gold', ['gold'], 'unknown', 'alkaline'), line('super-heavy-duty', ['super heavy duty'], 'economy', 'zinc_carbon')]),
  brand('powermax', 'Powermax'),
  brand('hy-ko', 'Hy-Ko', [], ['hy-ko products', 'hyko']),
  brand('moonrays', 'Moonrays'),
  brand('streamlight', 'Streamlight'),
  brand('heath-zenith', 'Heath Zenith', [], ['heath/zenith']),
  brand('hot-shot', 'Hot Shot'),
]

const BRAND_BY_ALIAS: ReadonlyMap<string, Brand> = new Map(BRANDS.flatMap((entry) => entry.aliases.map((alias) => [alias, entry] as const)))
const BRAND_BY_KEY: ReadonlyMap<string, Brand> = new Map(BRANDS.map((entry) => [entry.key, entry] as const))

export type BrandFound = Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>

const brandOpeningTitle = (title: string): Brand | null => {
  const canonical = canonicalizeText(title)
  return BRANDS.find((entry) => entry.aliases.some((alias) => canonical === alias || canonical.startsWith(`${alias} `))) ?? null
}

/**
 * What a retailer writes in the brand field when it names no brand, canonical
 * text. It is not a brand of that name: two products so marked are not known
 * to be one maker's, and neither is known to be another maker's than a named
 * brand. Seen on Home Depot product pages (27 November 2026).
 */
const NO_BRAND_WORDS: ReadonlySet<string> = new Set(['unbranded'])

/**
 * The brand field first; without one, a known brand that opens the title.
 * A brand named later in a title is usually the device a battery fits
 * ("Battery for Motorola …"), so it is not read.
 */
export function resolveBrand(brandRaw: string | null, title: string): BrandFound {
  const given = canonicalizeText(brandRaw ?? '')
  if (given !== '' && !NO_BRAND_WORDS.has(given)) {
    const known = BRAND_BY_ALIAS.get(given)
    return known === undefined ? { value: given, source: 'structured_data', is_known: false } : { value: known.key, source: 'structured_data', is_known: true }
  }
  const opening = brandOpeningTitle(title)
  return opening === null ? { value: null, source: 'none', is_known: false } : { value: opening.key, source: 'title', is_known: true }
}

export type LineFound = Readonly<{ key: string; tier: PerformanceTier; chemistry: KnownChemistry | null }>

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const namesLine = (canonicalTitle: string, alias: string): boolean =>
  new RegExp(String.raw`(?<![a-z0-9])${escapeForPattern(alias)}(?![a-z0-9])`).test(canonicalTitle)

/** The brand's line named in the title. Lines are listed with the longer name first (eneloop pro before eneloop). */
export function resolveLine(brandKey: string | null, title: string): LineFound | null {
  const lines = brandKey === null ? undefined : BRAND_BY_KEY.get(brandKey)?.lines
  if (lines === undefined) return null
  const canonical = canonicalizeText(title)
  const found = lines.find((entry) => entry.aliases.some((alias) => namesLine(canonical, alias)))
  return found === undefined ? null : { key: found.key, tier: found.tier, chemistry: found.chemistry }
}

/** Whether the dictionary lists any line for the brand: only then is a missing line worth counting. */
export const brandHasLines = (brandKey: string | null): boolean => brandKey !== null && (BRAND_BY_KEY.get(brandKey)?.lines.length ?? 0) > 0
