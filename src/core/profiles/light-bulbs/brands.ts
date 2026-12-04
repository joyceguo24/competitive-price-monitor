import type { AttributeSource, PerformanceTier } from '@/core/normalize/types'
import { canonicalizeText } from '@/core/text/text'

/**
 * The light bulb brands and product lines, from Fleet Farm's sitemap of 4
 * December 2026 (GE, Satco, GT-Lite, Westinghouse, Sylvania) and the brands
 * Home Depot sells bulbs under (EcoSmart and Commercial Electric are its own).
 * A brand the dictionary lacks is kept and marked unknown.
 *
 * A line names one kind of bulb within a brand, so two products of one line
 * with the same three keys and pack count are taken for the same item: GE's
 * Relax HD is kept apart from Relax, as it is sold apart. A tier is set only
 * where the maker sells a line above or below its others (GE: Basic, then
 * Relax and Refresh, then the HD lines and Reveal); everything else is
 * `unknown`. A line that fixes the light colour says so: GE's Relax is always
 * soft white, its Refresh always daylight.
 */

export type BulbLine = Readonly<{
  key: string
  /** Spellings as they appear in titles, canonical text, longest first within the brand's list. */
  aliases: readonly string[]
  tier: PerformanceTier
  /** The light colour every bulb of the line has, when the line fixes it. */
  colour: string | null
}>

export type BulbBrand = Readonly<{ key: string; name: string; aliases: readonly string[]; lines: readonly BulbLine[] }>

const line = (key: string, aliases: readonly string[], tier: PerformanceTier = 'unknown', colour: string | null = null): BulbLine => ({ key, aliases, tier, colour })

const brand = (key: string, name: string, lines: readonly BulbLine[] = [], extraAliases: readonly string[] = []): BulbBrand => ({
  key,
  name,
  aliases: [canonicalizeText(name), ...extraAliases],
  lines,
})

export const BRANDS: readonly BulbBrand[] = [
  brand(
    'ge',
    'GE',
    [
      // Listed before the plain lines: a title naming Relax HD names Relax as well.
      line('relax-hd', ['relax hd', 'relax led hd'], 'premium', '2700k'),
      line('refresh-hd', ['refresh hd', 'refresh led hd'], 'premium', '5000k'),
      line('reveal-hd', ['reveal hd', 'reveal led hd'], 'premium'),
      line('relax', ['relax'], 'standard', '2700k'),
      line('refresh', ['refresh'], 'standard', '5000k'),
      line('reveal', ['reveal'], 'premium'),
      line('basic', ['basic'], 'economy'),
      line('classic', ['classic']),
      line('ultra-bright', ['ultra bright']),
      // GE's smart bulbs: sold as C by GE (C-Life, C-Sleep), now as Cync.
      line('cync', ['cync', 'c by ge', 'c-life', 'c-sleep', 'c life', 'c sleep']),
    ],
    ['ge lighting', 'general electric', 'c by ge', 'cync'],
  ),
  brand('philips-hue', 'Philips Hue'),
  brand('philips', 'Philips', [line('ultra-definition', ['ultra definition'], 'premium'), line('ultra-efficient', ['ultra efficient'], 'premium'), line('warm-glow', ['warm glow'])], [
    'philips lighting',
  ]),
  brand('wiz', 'WiZ'),
  brand('feit-electric', 'Feit Electric', [line('enhance', ['enhance'], 'premium')], ['feit']),
  brand('sylvania', 'Sylvania', [line('truwave', ['truwave'], 'premium'), line('natural', ['natural series', 'natural'])], ['osram sylvania', 'ledvance']),
  brand('cree-lighting', 'Cree Lighting', [], ['cree']),
  brand('ecosmart', 'EcoSmart'),
  brand('commercial-electric', 'Commercial Electric'),
  brand('satco', 'Satco', [], ['satco products']),
  brand('gt-lite', 'GT-Lite', [], ['gt lite', 'gtlite']),
  brand('westinghouse', 'Westinghouse', [], ['westinghouse lighting']),
  brand('globe-electric', 'Globe Electric'),
  brand('bulbrite', 'Bulbrite'),
  brand('tcp', 'TCP', [], ['tcp lighting']),
  brand('euri-lighting', 'Euri Lighting', [], ['euri']),
  brand('sunco-lighting', 'Sunco Lighting', [], ['sunco']),
  brand('halco', 'Halco', [], ['halco lighting']),
  brand('luminus', 'Luminus'),
  brand('kasa', 'Kasa', [], ['kasa smart']),
  brand('wyze', 'Wyze'),
  brand('sengled', 'Sengled'),
  brand('lifx', 'LIFX'),
  brand('simply-conserve', 'Simply Conserve'),
  brand('moonrays', 'Moonrays'),
]

const ALIASES: readonly (readonly [string, BulbBrand])[] = BRANDS.flatMap((entry) => entry.aliases.map((alias) => [alias, entry] as const))
const BRAND_BY_ALIAS: ReadonlyMap<string, BulbBrand> = new Map(ALIASES)
const BRAND_BY_KEY: ReadonlyMap<string, BulbBrand> = new Map(BRANDS.map((entry) => [entry.key, entry] as const))
/** Longest first, so "Philips Hue" opening a title is not read as Philips. */
const ALIASES_LONGEST_FIRST: readonly (readonly [string, BulbBrand])[] = [...ALIASES].sort(([left], [right]) => right.length - left.length)

/** What a retailer writes in the brand field when it names no brand (seen on Home Depot, 27 November 2026). */
const NO_BRAND_WORDS: ReadonlySet<string> = new Set(['unbranded'])

export type BrandFound = Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>

const brandOpeningTitle = (title: string): BulbBrand | null => {
  const canonical = canonicalizeText(title)
  return ALIASES_LONGEST_FIRST.find(([alias]) => canonical === alias || canonical.startsWith(`${alias} `))?.[1] ?? null
}

/** The brand field first; without one, a known brand that opens the title (Fleet Farm's names do; Home Depot's do not). */
export function resolveBrand(brandRaw: string | null, title: string): BrandFound {
  const given = canonicalizeText(brandRaw ?? '')
  if (given !== '' && !NO_BRAND_WORDS.has(given)) {
    const known = BRAND_BY_ALIAS.get(given)
    return known === undefined ? { value: given, source: 'structured_data', is_known: false } : { value: known.key, source: 'structured_data', is_known: true }
  }
  const opening = brandOpeningTitle(title)
  return opening === null ? { value: null, source: 'none', is_known: false } : { value: opening.key, source: 'title', is_known: true }
}

export type LineFound = Readonly<{ key: string; tier: PerformanceTier; colour: string | null }>

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const namesLine = (canonicalTitle: string, alias: string): boolean => new RegExp(String.raw`(?<![a-z0-9])${escapeForPattern(alias)}(?![a-z0-9])`).test(canonicalTitle)

/** Whether the dictionary lists any line for the brand: only then is a product of the brand without a line worth counting. */
export const brandHasLines = (brandKey: string | null): boolean => brandKey !== null && (BRAND_BY_KEY.get(brandKey)?.lines.length ?? 0) > 0

/** The brand's line named in the title, the first of the brand's list that is. */
export function resolveLine(brandKey: string | null, title: string): LineFound | null {
  const lines = brandKey === null ? undefined : BRAND_BY_KEY.get(brandKey)?.lines
  if (lines === undefined) return null
  const canonical = canonicalizeText(title)
  const found = lines.find((entry) => entry.aliases.some((alias) => namesLine(canonical, alias)))
  return found === undefined ? null : { key: found.key, tier: found.tier, colour: found.colour }
}
