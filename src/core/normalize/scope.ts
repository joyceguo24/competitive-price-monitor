import { canonicalizeText } from '../text/text'
import type { ScopeReason, Size } from './types'

/**
 * The scope filter (design doc 6.3). Scope is decided by product type and
 * only for positive reasons: a product is in scope unless a rule here names
 * what else it is. The rules run in order and the first that applies gives
 * the reason. A product nothing is known about stays in scope, where its
 * missing attributes are counted against the normalizer.
 *
 * A product set aside by mistake is worse than one kept by mistake: it gets
 * no product call, so no specification table can correct it. So a word that
 * also appears on consumer cells ("marine", "vacuum", "built-in", "for
 * Flashlights", "Replacement Batteries") counts only when the title names no
 * size from the vocabulary, and a charger or accessory counts only when it
 * is the product, not something the title says is absent or printed on.
 */

export type ScopeFacts = Readonly<{
  title: string
  /** The resolved size: a vocabulary size, `multiple`, `other` or `unknown`. */
  size: Size
}>

/** Phrases that mention a charger or accessory the product does not include. */
const NOT_INCLUDED = /(?:charger|holder|tester|case)s?\s+(?:is\s+|are\s+)?not\s+included|(?:without|no)\s+(?:an?\s+)?(?:charger|holder|tester|case)s?/g
const CHARGER =
  /(?<![a-z])chargers?(?![a-z])|charging\s+(?:station|pad|dock|stand|systems?|case)|wireless\s+charg|maintainer|power bank|power supply|power source|(?<![a-z])qi(?![a-z])/
/** A battery sold with its charger, either way round. */
const WITH_CHARGER =
  /batter(?:y|ies)?\b.{0,120}?(?:\+|\bplus\b|\bwith\b|\bw\/|&)\s*(?:[a-z0-9-]+\s+){0,3}charger|charger\s+with\b.{0,120}?batter|includes?\b.{0,120}?charger|\+\s*(?:[a-z0-9]+\s+){0,2}charger|\bplus\s+(?:[a-z0-9]+\s+){0,2}charger/
/** A device sold with batteries. */
const WITH_DEVICE = /(?:flashlight|lantern|headlamp|detector|alarm|light)s?\s+(?:with|includes?|\+)\s+(?:[a-z0-9]+\s+){0,3}batter/
/** Things that are never a battery, however they are introduced. */
const ACCESSORY_ALWAYS = /hydrometer|filler|wire harness/
/** Things that are the product when the title is about them, and an extra when it says "with" or "and". */
const ACCESSORY = /(?:battery\s+)?(?:holder|tester)s?\b|battery\s+(?:storage\s+)?(?:case|box|organizer)s?\b|battery\s+storage\b/g
/** What comes just before an accessory word when the accessory is an extra, or printed on the cell ("On-Battery Tester"). */
const INTRODUCED_AS_EXTRA = /(?:\b(?:with|includes?|including|plus|and)|[+&])\s+(?:[a-z-]+\s+){0,3}$|\bon-$/
const DEVICE = /solar panel|power station|inverter|generator|jump starter/
const POWER_TOOL = /redlithium|\bm1[28]\b|power tool|cordless tool/
const LEAD_ACID = /sealed lead acid|lead[- ]acid|\bsla\b|\bagm\b|deep cycle/
/** Vehicle words that also describe where a consumer cell is used; they count only without a vocabulary size. */
const VEHICLE_USE = /\bgel\b|\bmarine\b|automotive|\blawn\b|mower|golf cart|(?<![a-z0-9.])\d+(?:\.\d+)?\s?ah\b/
/** A product family that is always a made-to-order pack, whatever cells its model number names. */
const CUSTOM_PACK = /custom packs/
/** Packs made for one kind of device. The wording also turns up on consumer cells, so it counts only without a vocabulary size. */
const DEVICE_PACK = new RegExp(
  [
    'emergency lighting',
    'security system',
    'fire alarm',
    'door lock',
    'meter battery',
    'medical battery',
    'time clock',
    'remote control battery',
    'bathroom automation',
    'walkie talkie',
    '2-way radio',
    'two-way radio',
    'airsoft',
    String.raw`\baeg\b`,
    'roomba',
    'vacuum',
    'scooter',
    'wheelchair',
    'ride[- ]on',
    'game feeder',
    'butterfly',
    String.raw`\bni-?ca?d\b`,
    'built-in',
    String.raw`batter(?:y|ies)\s+(?:pack\s+)?for\b`,
    String.raw`\breplaces\b`,
    String.raw`\breplacement\s+for\b`,
    String.raw`\breplacement\s+batter`,
    String.raw`lithium[- ]ion\s+battery\b`,
    'lithium[- ]polymer',
    String.raw`\bbattery\s+pack\b`,
  ].join('|'),
)

const VOLTAGE = /(?<![a-z0-9.])(\d{1,3}(?:\.\s?\d+)?)[- ]?v(?:olts?)?(?![a-z0-9])/g
/** Nominal voltages of the sizes in the vocabulary (a 23A is 12 V). */
const CONSUMER_VOLTAGES: readonly number[] = [1.2, 1.5, 3, 3.6, 3.7, 9, 12]

/**
 * The title names a voltage and none of the voltages it names belongs to a
 * size in the vocabulary: a 6-volt or 7.5-volt battery is some other size.
 */
export function namesOnlyOtherVoltages(title: string): boolean {
  const voltages = [...canonicalizeText(title).matchAll(VOLTAGE)].map((match) => Number((match[1] ?? '').replace(/\s/g, '')))
  return voltages.length > 0 && !voltages.some((voltage) => CONSUMER_VOLTAGES.includes(voltage))
}

const isVocabularySize = (size: Size): boolean => size !== 'unknown' && size !== 'other'

/** An accessory word that is the product itself: not introduced as an extra, and not something printed on a cell. */
const namesAccessory = (text: string): boolean =>
  ACCESSORY_ALWAYS.test(text) || [...text.matchAll(ACCESSORY)].some((match) => !INTRODUCED_AS_EXTRA.test(text.slice(0, match.index)))

type ScopeRule = Readonly<{ reason: ScopeReason; applies: (text: string, size: Size) => boolean }>

const SCOPE_RULES: readonly ScopeRule[] = [
  { reason: 'bundle', applies: (text) => CHARGER.test(text) && WITH_CHARGER.test(text) },
  { reason: 'charger', applies: (text) => CHARGER.test(text) },
  { reason: 'bundle', applies: (text) => WITH_DEVICE.test(text) },
  { reason: 'accessory', applies: namesAccessory },
  { reason: 'device', applies: (text) => DEVICE.test(text) },
  { reason: 'power_tool_pack', applies: (text) => POWER_TOOL.test(text) },
  { reason: 'vehicle_battery', applies: (text, size) => LEAD_ACID.test(text) || (!isVocabularySize(size) && VEHICLE_USE.test(text)) },
  { reason: 'device_pack', applies: (text, size) => CUSTOM_PACK.test(text) || (!isVocabularySize(size) && DEVICE_PACK.test(text)) },
  { reason: 'multi_size', applies: (_text, size) => size === 'multiple' },
  { reason: 'size_outside_vocabulary', applies: (_text, size) => size === 'other' },
]

/** The reason a product is out of scope, or null when it is in scope. */
export function decideScope(facts: ScopeFacts): ScopeReason | null {
  const text = canonicalizeText(facts.title).replace(NOT_INCLUDED, ' ')
  return SCOPE_RULES.find((scopeRule) => scopeRule.applies(text, facts.size))?.reason ?? null
}
