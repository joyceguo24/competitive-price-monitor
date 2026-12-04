import { canonicalizeText } from '@/core/text/text'
import { OTHER, type ScopeReason } from './vocabulary'

/**
 * Which products of a light bulb search are household bulbs to compare. A
 * product is in scope unless a rule here names what else it is; the rules run
 * in order and the first that applies gives the reason. A product set aside by
 * mistake is worse than one kept by mistake (it gets no product call, so no
 * specification table can correct it), so each rule names the product, not a
 * word a household bulb's title may also carry.
 *
 * Decided here: appliance bulbs are compared when their shape is in the
 * vocabulary (an A15 oven bulb is an E26 household bulb); tubular appliance
 * bulbs (T7, T8 microwave) are not, by their shape. Linear and circular
 * tubes (T5, T8, T12, circline, pin-base CFL) are set aside: they are sold by
 * length, pins and ballast, and have no incandescent equivalent. Heat lamps
 * and plant lights are bought for heat or growth rather than light, and HID,
 * mogul-base, corn and panel lamps for barns and shops; none of them is
 * described by shape, brightness and colour.
 */

export type ScopeFacts = Readonly<{
  title: string
  /** The resolved size: a vocabulary size, `multiple`, `other` or `unknown`. */
  size: string
  isMultiSize: boolean
}>

/** Automotive bulb numbers. A number followed by a unit (880 lumens, 3157 K) is not one. */
const VEHICLE_NUMBER = new RegExp(
  String.raw`(?<![a-z0-9.])(?:de3175|194|168|158|161|906|912|921|922|1003|1141|1154|1156|1157|1893|1895|2057|2357|2825|3047|3057|3156|3157|3457|3757|4057|4114|4157|5007|5202|6411|6418|7440|7443|7444|7506|7528|88[0156]|89[013468]|900[3-8]|901[12]|9040|9055|9140|9145)` +
    String.raw`(?!\s?(?:lm|lumens?|k|kelvin|w|watts?|hours?|hrs?)(?![a-z]))[a-z]{0,5}\d?(?![a-z0-9])`,
)
const VEHICLE_WORDS =
  /\bheadlights?\b|\bfog\s+(?:light|lamp|bulb)s?\b|\btail\s?lights?\b|\bturn\s+signal|\bbrake\s+lights?\b|\bmarker\s+lights?\b|\blicense\s+plate|\bsealed\s+beam|\bautomotive\b|\bmotorcycle\b|\btrailer\b|\bcar\b|\btruck\b|\btractor\b|\bmini\s+(?:bulb|lamp)s?\b|\bminiature\b|\bsilverstar\b|\bxtravision\b|\bzevo\b|\bauxiliary\b|(?<![a-z0-9])h(?:1|3|4|7|8|9|10|11|13|16)[a-z]{0,2}(?![a-z0-9])/
const FLASHLIGHT = /flashlight|headlamp|lantern\s+bulb|\bfor\s+(?:an?\s+)?\d+(?:\.\d+)?\s?v(?:olt)?\s+lantern|\bkrypton\b|(?<![a-z0-9])pr\d{1,2}(?![a-z0-9])|mag-?lite/
const NIGHT_LIGHT = /night[- ]?lights?/
const STRING_LIGHTS =
  /\bstrings?\b|\blight\s+(?:set|strand)s?\b|\bgarland|\bicicle|net[- ]style|\brope\s+lights?|fairy\s+lights?|\btwinkl|christmas|\bholiday\b|halloween|(?<![a-z0-9])c[679](?![a-z0-9])|\bmini\s+lights\b/
const LED_STRIP = /\bstrip\b|\bstrip\s+lights?|tape\s+lights?|light\s+tape|under[- ]cabinet/
const HEAT_LAMP = /heat[- ]?lamps?|heat\s+bulbs?|infrared|brooder|ceramic\s+heat|reptile|basking/
const GROW_LIGHT = /\bgrow(?:ing)?\b|\bplants?\b|aquarium|hydroponic/
const UTILITY_LAMP =
  /\bhid\b|metal[- ]halide|high[- ]pressure\s+sodium|\bsodium\b|\bmercury\b|multi-vapou?r|lucalox|\bmogul\b|(?<![a-z0-9.])e-?39(?![a-z0-9])|\bcorn\b|\bpanels?\b|deformable|high[- ]bay|\bufo\b/
const TUBE_WORDS = /\btubes?\b|circline|u-bent|\bbiax\b|\blinear\b|(?<!compact\s)fluorescent/
const TUBE_CODE = /(?<![a-z0-9.])t-?(?:5|8|12)(?![a-z0-9])/
/** A tubular bulb that is not a fluorescent tube: GE's T8 microwave bulb is incandescent. */
const NOT_A_TUBE = /incandescent|halogen|microwave|oven|appliance/
const ACCESSORY =
  /\bswitch(?:es)?\b|\bdimmers?\b|\bplugs?\b(?!-in)|\boutlets?\b|\bsockets?\b|\badapters?\b|\blamp\s?holders?\b|\bballasts?\b|\b(?:tube|lamp)\s+guards?\b|\bbulb\s+changer|\bchanging\s+pole|\bstarter\s+kit/g
const FIXTURE =
  /\bfixtures?\b|\blamp\s?posts?\b|\bpost\s+lights?\b|\b(?:table|floor|desk)\s+lamps?\b|\blanterns?\b|\bsolar\b|\bflush[- ]mount|\bvapou?r[- ]tight\b|\bwall[- ]pack|\bsecurity\s+lights?\b|\barea\s+lights?\b|\bshop\s+lights?\b|\bwraparound\b|\btroffer|\bdownlights?\b|\brecessed\s+(?:light|lighting|kit|trim)|\btrack\s+light|\bintegrated\b|\b(?:single|twin|dual|triple)[- ]head\b/g
/** What comes just before an accessory or fixture word that is not the product: "works with dimmer switches", "for table lamps". */
const INTRODUCED = /(?:\b(?:with|w\/|for|includes?|including|plus|and|in|compatible)|[+&])\s+(?:[a-z0-9-]+,?\s+){0,3}$/
/** Phrases that mention an accessory the bulb only works with. */
const WORKS_WITH = /\b(?:dimmer|switch)[- ]compatible\b|\bcompatible\s+with\s+(?:dimmers?|switch(?:es)?)\b/g
const ASSORTMENT = /\bassort(?:ed|ment)\b|\bvariety\b|\bmixed\s+pack|\bcombo\s+pack/

/** A word that is the product itself: not introduced as something the bulb fits or works with. */
const namesItself = (text: string, words: RegExp): boolean => [...text.matchAll(words)].some((match) => !INTRODUCED.test(text.slice(0, match.index)))

const isTube = (text: string): boolean => TUBE_WORDS.test(text) || (TUBE_CODE.test(text) && !NOT_A_TUBE.test(text))

type ScopeRule = Readonly<{ reason: ScopeReason; applies: (text: string, facts: ScopeFacts) => boolean }>

const SCOPE_RULES: readonly ScopeRule[] = [
  { reason: 'vehicle_bulb', applies: (text) => VEHICLE_WORDS.test(text) || VEHICLE_NUMBER.test(text) },
  { reason: 'flashlight_bulb', applies: (text) => FLASHLIGHT.test(text) },
  { reason: 'night_light', applies: (text) => NIGHT_LIGHT.test(text) },
  { reason: 'string_lights', applies: (text) => STRING_LIGHTS.test(text) },
  { reason: 'led_strip', applies: (text) => LED_STRIP.test(text) },
  { reason: 'heat_lamp', applies: (text) => HEAT_LAMP.test(text) },
  { reason: 'grow_light', applies: (text) => GROW_LIGHT.test(text) },
  { reason: 'utility_lamp', applies: (text) => UTILITY_LAMP.test(text) },
  { reason: 'linear_tube', applies: isTube },
  { reason: 'accessory', applies: (text) => namesItself(text, ACCESSORY) },
  { reason: 'fixture', applies: (text) => namesItself(text, FIXTURE) },
  { reason: 'mixed_pack', applies: (_text, facts) => facts.isMultiSize },
  { reason: 'shape_outside_vocabulary', applies: (_text, facts) => facts.size === OTHER },
]

/** The reason a product is out of scope, or null when it is in scope. */
export function decideScope(facts: ScopeFacts): ScopeReason | null {
  const text = canonicalizeText(facts.title).replace(WORKS_WITH, ' ')
  return SCOPE_RULES.find((scopeRule) => scopeRule.applies(text, facts))?.reason ?? null
}

/** The title says the pack holds several kinds of bulb. */
export const namesAssortment = (title: string): boolean => ASSORTMENT.test(canonicalizeText(title))
