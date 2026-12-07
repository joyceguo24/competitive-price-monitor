import type { AttributeSource, PerformanceTier } from '@/core/normalize/types'
import { canonicalizeText } from '@/core/text/text'

/**
 * The brands and product lines of trash bags, from Fleet Farm's sitemap of
 * 4 December 2026 and Home Depot's store brands (HDX, Husky). A brand the
 * dictionary lacks is kept and marked unknown, so it can be counted and added.
 *
 * A line is the maker's construction line (ForceFlexPlus, Ultra Strong), not
 * its scent: two scents of one line are sold at one price, so a lavender and
 * a fresh-clean bag of one line, capacity, closure and count are one item for
 * pricing. The scent is kept in the record's details. A tier is set only where
 * the maker ranks its lines itself (ForceFlexPlus above ForceFlex, Ultra
 * Strong above Strong); everything else is `unknown`. Changing anything here
 * changes results, so the profile's version goes up with it.
 */

export type BagLine = Readonly<{
  key: string
  /** Spellings as they appear in titles, canonical text. */
  aliases: readonly string[]
  tier: PerformanceTier
}>

export type BagBrand = Readonly<{ key: string; name: string; aliases: readonly string[]; lines: readonly BagLine[] }>

const line = (key: string, aliases: readonly string[], tier: PerformanceTier = 'unknown'): BagLine => ({ key, aliases, tier })

const brand = (key: string, name: string, lines: readonly BagLine[] = [], extraAliases: readonly string[] = []): BagBrand => ({
  key,
  name,
  aliases: [canonicalizeText(name), ...extraAliases],
  lines,
})

/** Lines are listed with the longer name first, and a line before the feature it carries: "ForceFlex … OdorShield" is ForceFlex. */
export const BRANDS: readonly BagBrand[] = [
  brand('glad', 'Glad', [
    line('forceflex-plus', ['forceflexplus', 'forceflex plus', 'force flex plus', 'force-flex plus', 'forceflex+'], 'premium'),
    line('forceflex', ['forceflex', 'force flex', 'force-flex'], 'standard'),
    line('quick-tie', ['quick-tie', 'quick tie', 'quicktie']),
    line('odorshield', ['odorshield', 'odor shield', 'odor-shield']),
  ]),
  brand('hefty', 'Hefty', [
    line('ultra-strong', ['ultra strong', 'ultra-strong', 'ultrastrong'], 'premium'),
    line('extra-strong', ['extra strong', 'extra-strong']),
    line('load-and-carry', ['load & carry', 'load and carry', 'load-and-carry', "load 'n carry", 'load n carry', 'load-n-carry']),
    line('cinch-sak', ['cinch sak', 'cinch-sak', 'cinchsak']),
    line('steel-sak', ['steel sak', 'steel-sak']),
    line('multipurpose', ['multipurpose', 'multi-purpose', 'multi purpose']),
    line('strong', ['strong'], 'standard'),
  ]),
  brand('ruffies', 'Ruffies', [line('flexx', ['flexx'])]),
  brand('essential-everyday', 'Essential Everyday', [line('superflex', ['superflex', 'super flex'])]),
  brand('iron-hold', 'Iron Hold', [line('right-fit', ['right fit', 'right-fit']), line('flex', ['flex'])], ['ironhold']),
  brand('iron-brigade', 'Iron Brigade', [], ['ironbrigade']),
  brand('color-scents', 'Color Scents', [], ['colorscents']),
  brand('rough-stuff', 'Rough Stuff'),
  brand('fleet-farm', 'Fleet Farm', [], ['fleetfarm']),
  brand('hdx', 'HDX'),
  brand('husky', 'Husky'),
  brand('simplehuman', 'simplehuman', [], ['simple human']),
]

const BRAND_BY_ALIAS: ReadonlyMap<string, BagBrand> = new Map(BRANDS.flatMap((entry) => entry.aliases.map((alias) => [alias, entry] as const)))
const BRAND_BY_KEY: ReadonlyMap<string, BagBrand> = new Map(BRANDS.map((entry) => [entry.key, entry] as const))

/** What a brand field says when it names no maker: not a brand of that name (as `src/core/normalize/brands.ts`). */
const NO_BRAND_WORDS: ReadonlySet<string> = new Set(['unbranded', 'generic'])

export type BrandFound = Readonly<{ value: string | null; source: AttributeSource; is_known: boolean }>

const brandOpeningTitle = (title: string): BagBrand | null => {
  const canonical = canonicalizeText(title)
  return BRANDS.find((entry) => entry.aliases.some((alias) => canonical === alias || canonical.startsWith(`${alias} `))) ?? null
}

/**
 * The brand field first; without one, a known brand that opens the title.
 * Home Depot's titles leave the brand out and Fleet Farm's sometimes do, so
 * the field is the better witness; a brand named later in a title is the can
 * or holder a bag fits, not its maker.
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

export type LineFound = Readonly<{ key: string; tier: PerformanceTier }>

const escapeForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)
const namesLine = (canonicalTitle: string, alias: string): boolean => new RegExp(String.raw`(?<![a-z0-9])${escapeForPattern(alias)}(?![a-z0-9])`).test(canonicalTitle)

/** The known brand's line the title names, or null. */
export function resolveLine(brandKey: string | null, title: string): LineFound | null {
  const lines = brandKey === null ? undefined : BRAND_BY_KEY.get(brandKey)?.lines
  if (lines === undefined) return null
  const canonical = canonicalizeText(title)
  const found = lines.find((entry) => entry.aliases.some((alias) => namesLine(canonical, alias)))
  return found === undefined ? null : { key: found.key, tier: found.tier }
}

/** Whether the dictionary lists any line for the brand: only then is a product without one worth counting. */
export const brandHasLines = (brandKey: string | null): boolean => brandKey !== null && (BRAND_BY_KEY.get(brandKey)?.lines.length ?? 0) > 0
