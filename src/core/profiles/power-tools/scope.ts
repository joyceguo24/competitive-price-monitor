import type { KindRead } from './tool-kind'
import type { ScopeReason } from './vocabulary'
import { headOf } from './words'

/**
 * The power tools profile's scope rules. As for batteries, scope is decided
 * only for positive reasons: a product is compared unless a rule here names
 * what else it is, and a product nothing is known about stays in scope, where
 * its missing attributes are counted. The rules run in order; the first that
 * applies gives the reason.
 *
 * A word is read in the product's own name, not among the extras it comes
 * with: "Drill Kit w/ Bag" is a drill, "Tool Bag" is storage, "Impact Driver
 * Bit Set" is bits. A product sold on a tool battery (a fan, a heater, a
 * radio) is not a tool, while a light on one is.
 */

const words = (alternatives: string): RegExp => new RegExp(String.raw`\b(?:${alternatives})\b`)

const ACCESSORY = words(
  [
    // An abrasive chop saw or cut-off machine is a saw; Milwaukee's SHOCKWAVE line is impact-duty bits.
    'bits?|bit (?:set|holder|tips?)|blades?|sockets?|abrasives?(?! (?:chop|cut))|shockwave|impact duty|sanding (?:sheets?|discs?|pads?|belts?)|sheets',
    'discs?|wheels?|chains?|guide bars?',
    'trimmer (?:line|head)|attachments?|adapters?|adaptors?|extensions?|universal joint|holders?|protective boot|filters?|dust bags?|nozzles?|hoses?',
    'wands?|guards?|bases?|stand(?! light)|stands|brackets?|jaws?|sleeves?|mandrels?|arbors?|collets?|tpi|teeth|hole ?saws?|hole dozer|nut ?drivers?',
    'impact ready|knives|brush(?:es)?|straps?|tie downs?|staples|nails|brads|pins|rivets|glue sticks|sets?|accessor(?:y|ies)|cords?|couplers?|plugs?',
    'cartridges?|tips?|grit|lens|replacement (?:head|parts?)|repair kit',
  ].join('|'),
)
const APPAREL = words(
  'heated|jackets?|hoodies?|vests?|gloves?|socks?|beanies?|shirts?|pants|bibs?|coveralls?|boots?|hard hats?|hats?|helmets?|glasses|goggles|ear ?plugs|ear muffs?|neck gaiters?|knee pads?|apparel|workwear|sweatshirts?',
)
const AUDIO = words('radios?|speakers?|ear ?buds|music|headphones?')
/** A charger built into a case is a charger. */
const CHARGER_BOX = /\bcharger box\b/g
const STORAGE = words(
  '(?:tool ?)?box(?:es)?(?! ratchet)|cases?|organizers?|trays?|racks?|carts?|bags?|totes?|crates?|cabinets?|chests?|drawers?|shelf|shelves|work ?bench(?:es)?|holsters?|tool rig|tool belt|pouch(?:es)?|backpack(?! (?:vacuum|vac|sprayer|blower))|storage',
)
const OUTDOOR_POWER = words(
  'mowers?|string trimmers?|line trimmers?|hedge trimmers?|trimmers?|edgers?|blowers?|chain ?saws?|pole saws?|pruning (?:saws?|shears?)|pruners?|hatchet|snow (?:blowers?|throwers?|shovels?)|power (?:sweeper|broom|cleaner|head)|sweepers?|pressure washers?|sprayers?|cultivators?|tillers?|brush cutters?|quik lok|log splitters?|lawn|garden|leaf',
)
const AIR_TOOL = words('pneumatic|compressors?|air (?:chisel|hammer|ratchet|guns?|tools?|hoses?|lines?|filters?|regulators?|drills?|sanders?|grinders?|nailers?|staplers?|impact)|blow ?guns?|couplers?|plug kit')
const NOT_A_TOOL = words('heaters?|fans?|power stations?|inverters?|jump starters?|coolers?|coffee|decals?|stools?|sawhorses?|work supports?|(?:utility|sump|submersible) pumps?')
/** A power supply or source is a device; one that is also a charger ("Compact Charger and Portable Power Source") is a charger. */
const POWER_SUPPLY = words('power (?:supply|supplies|source|bank)')
const CHARGER = words('chargers?')
/** Measuring and hand tools, whatever powers them. */
const MEASURING_OR_HAND = words(
  'multimeters?|meters?|testers?|voltage detectors?|detectors?|temp guns?|thermometers?|lasers?|tape measures?|levels?|squares?|knife|pliers|snips|chalk (?:reels?|lines?)|clamps?|fish (?:sticks?|tapes?)|wire strippers?|strippers?|pry bars?|utility bars?|scrapers?',
)
/** Hand tools whose names a power tool's title may also hold, so they count only when nothing says the product is powered. */
const HAND_TOOL = words('hammers?|wrench(?:es)?|screwdrivers?|chisels?|saws?|hack ?saws?|tackers?|staple guns?|drivers?|ratcheting|picks?')

const TOOL_VOLTS = String.raw`(?<![\d.])(?:4|8|10\.8|12|14\.4|18|20|36|40|54|56|60|72|80|120) ?v(?:olts?)?\b`
const POWERED = new RegExp(
  String.raw`\b(?:m4|m12|m18|mx fuel|fuel|redlithium|cordless|corded|electric|brushless|lithium ion|li ion|lithium|nicd|atomic|flexvolt|powerstack|xr|tool only|bare|one key|vsr|batter(?:y|ies)|chargers?|ac dc)\b|${TOOL_VOLTS}|(?<![\d.])\d{1,2}(?:\.\d)? ?amps?\b`,
)
const PLATFORM = /\b(?:m12|m18|mx fuel|flexvolt|powerstack|xr|atomic)\b|(?<![\d.])(?:12|18|20|40|60) ?v(?:olts?)?\b/

/** The words say the product runs on a battery or the mains. A model number can say so too; the normalizer adds that. */
export const namesPower = (text: string): boolean => POWERED.test(text)
/** The words name a tool battery platform: what makes a light a tool. */
export const namesPlatform = (text: string): boolean => PLATFORM.test(text)

export type ScopeFacts = Readonly<{
  words: string
  kind: KindRead
  /** The title or model number says the product is powered. */
  isPowered: boolean
  /** The title or model number names a tool battery platform. */
  isOnPlatform: boolean
}>

type ScopeRule = Readonly<{ reason: ScopeReason; applies: (head: string, facts: ScopeFacts) => boolean }>

const SCOPE_RULES: readonly ScopeRule[] = [
  { reason: 'accessory', applies: (head) => ACCESSORY.test(head) },
  { reason: 'apparel', applies: (head) => APPAREL.test(head) },
  { reason: 'audio', applies: (head) => AUDIO.test(head) },
  { reason: 'storage', applies: (head) => STORAGE.test(head.replace(CHARGER_BOX, 'charger')) },
  { reason: 'outdoor_power', applies: (head) => OUTDOOR_POWER.test(head) },
  { reason: 'air_tool', applies: (head) => AIR_TOOL.test(head) },
  { reason: 'not_a_tool', applies: (head, facts) => NOT_A_TOOL.test(head) || (POWER_SUPPLY.test(head) && !CHARGER.test(facts.words)) },
  { reason: 'hand_tool', applies: (head, facts) => facts.kind.kind === null && (MEASURING_OR_HAND.test(head) || (!facts.isPowered && HAND_TOOL.test(head))) },
]

/** A kind that also exists without a motor, with nothing to say this one has one; a light needs a battery platform. */
function unpoweredReason({ kind, isPowered, isOnPlatform }: ScopeFacts): ScopeReason | null {
  const isTool = kind.needsPlatform ? isOnPlatform : isPowered
  return isTool ? null : kind.unpowered
}

/** The reason a product is not compared, or null when it is. */
export function decideScope(facts: ScopeFacts): ScopeReason | null {
  const head = headOf(facts.words)
  return SCOPE_RULES.find((scopeRule) => scopeRule.applies(head, facts))?.reason ?? unpoweredReason(facts)
}
