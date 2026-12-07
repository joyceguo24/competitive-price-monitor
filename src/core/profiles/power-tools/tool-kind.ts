import { findAmpHours } from './capacity'
import { OTHER, type ScopeReason, type ToolKind } from './vocabulary'
import { extrasStartOf, headOf, kindTextOf } from './words'

/**
 * Reads the kind of tool a title names (the `size` key). Rules run in a fixed
 * order, most specific first, and what one reads is blanked before the next
 * runs, so a "Hammer Drill/Driver" is not also a drill/driver and an "Impact
 * Driver" not also a screwdriver. A title naming two tools is a combo kit; a
 * title naming no tool may be a battery, a charger or both.
 *
 * Some kinds also exist without a motor: a hand ratchet, a manual stapler, a
 * flashlight, an air impact wrench. A rule says what such a product is when
 * nothing in its title or model number says it is powered; scope decides.
 */

type KindRule = Readonly<{ kind: ToolKind | typeof OTHER; pattern: RegExp; unpowered: ScopeReason | null }>

const rule = (kind: ToolKind | typeof OTHER, alternatives: string, unpowered: ScopeReason | null = null): KindRule => ({
  kind,
  pattern: new RegExp(String.raw`\b(?:${alternatives})\b`, 'g'),
  unpowered,
})

const NAILER_AFTER = String.raw`(?:[a-z0-9.]+ ){0,3}?nailer`

const KIND_RULES: readonly KindRule[] = [
  // Tools outside the vocabulary, read first so their words are not read as a kind they resemble.
  rule(OTHER, 'vacuum pump|track saw|plunge saw|bench grinder|cut ?off saw|concrete saw|cut ?out tool|rotary tool|nibbler|expansion tool|press tool'),
  rule(OTHER, 'drain (?:snake|cleaner|auger)|inspection camera|m ?spector|soldering iron|transfer pump|band ?file|grabo|stud (?:and )?joist drill|drill press|mixer'),
  rule(OTHER, String.raw`shears?|rivet tool|(?:tubing|pipe|pvc|cable) cutter|crimper|caulk gun|(?:adhesive|glue) gun|(?<!oscillating )multi ?tool`, 'hand_tool'),
  rule('rotary_hammer', 'rotary hammer(?: drill)?|demolition hammer'),
  rule('hammer_drill', 'hammer ?drill(?: driver)?'),
  rule('right_angle_drill', 'right angle (?:[a-z0-9.]+ ){0,4}?drill(?: driver)?'),
  rule('impact_driver', 'impact driver|hex impact(?: driver)?|hydraulic (?:impact )?driver'),
  rule('impact_wrench', 'impact wrench(?:es)?|htiw|high torque impact(?: wrench)?', 'air_tool'),
  rule('ratchet', 'ratchet(?! (?:tie|straps?))', 'hand_tool'),
  rule('screwdriver', 'screw ?driver|screw ?gun|scru ?gun', 'hand_tool'),
  rule('drill_driver', 'drill(?: driver)?(?! (?:bits?|holster|attachment|chuck|guide|stand))'),
  rule('circular_saw', 'circular saw|circ saw|worm drive(?: style)? saw|rear handle saw'),
  rule('reciprocating_saw', 'reciprocating saw|recip saw|sawzall|hackzall'),
  rule('jigsaw', 'jig ?saw'),
  rule('miter_saw', 'mitre saw|miter saw'),
  rule('table_saw', 'table saw'),
  rule('band_saw', 'band ?saw'),
  rule('chop_saw', 'chop saw|cut ?off machine'),
  rule('oscillating_tool', 'oscillating(?: multi)?(?: ?tool)?'),
  rule('cut_off_tool', 'cut ?off tool', 'air_tool'),
  rule('die_grinder', 'die grinder', 'air_tool'),
  rule('angle_grinder', '(?:angle |cut ?off )?grinder'),
  rule('polisher', 'polisher(?: sander)?'),
  rule('sander', 'sander', 'air_tool'),
  rule('pin_nailer', `pin nailer|pinner|23 ?(?:ga|gauge) ${NAILER_AFTER}`, 'air_tool'),
  rule('brad_nailer', `brad nailer|18 ?(?:ga|gauge) ${NAILER_AFTER}`, 'air_tool'),
  rule('finish_nailer', `finish nailer|1[56] ?(?:ga|gauge) ${NAILER_AFTER}`, 'air_tool'),
  rule('framing_nailer', `framing nailer|(?:2[0-8]|3[0-4]) ?(?:degree|deg) ${NAILER_AFTER}`, 'air_tool'),
  rule('roofing_nailer', 'coil roofing(?: nailer)?|roofing nailer', 'air_tool'),
  // A nailer whose type the title does not say.
  rule(OTHER, 'nailer', 'air_tool'),
  rule('stapler', 'stapler|multi ?tacker', 'hand_tool'),
  rule('router', 'router|laminate trimmer'),
  rule('planer', 'planer'),
  rule('area_light', '(?:tower|tripod|site|stand) light', 'not_a_tool'),
  // "Light Only" says a light comes bare; it is not a second light.
  rule('light', 'lights?(?! only)|spot ?light|flash ?light|head ?lamp|pen ?light|lantern', 'not_a_tool'),
  // "50-1000 VAC" is a voltage, not a vacuum.
  rule('vacuum', '(?<![0-9] )vac(?:uum)?s?|dust extractor'),
  rule('inflator', 'inflator', 'air_tool'),
  rule('grease_gun', 'grease gun', 'hand_tool'),
  rule('heat_gun', 'heat gun'),
]

type Named = Readonly<{ kind: ToolKind | typeof OTHER; unpowered: ScopeReason | null; index: number; isExtra: boolean }>
type Scan = Readonly<{ text: string; named: readonly Named[] }>

const scanWith =
  (extrasAt: number) =>
  (scan: Scan, kindRule: KindRule): Scan => {
    const matches = [...scan.text.matchAll(kindRule.pattern)]
    if (matches.length === 0) return scan
    const named = matches.map((match) => ({ kind: kindRule.kind, unpowered: kindRule.unpowered, index: match.index, isExtra: extrasAt >= 0 && match.index > extrasAt }))
    return { text: scan.text.replace(kindRule.pattern, (matched) => ' '.repeat(matched.length)), named: [...scan.named, ...named] }
  }

/** A light or a dust extractor named after "with" comes with the tool; another tool named there makes a combo kit. */
const KINDS_THAT_COME_WITH: ReadonlySet<string> = new Set(['light', 'area_light', 'vacuum'])

function namedKinds(text: string): readonly Named[] {
  const { named } = KIND_RULES.reduce(scanWith(extrasStartOf(text)), { text, named: [] })
  return named.filter((entry) => !(entry.isExtra && KINDS_THAT_COME_WITH.has(entry.kind))).toSorted((left, right) => left.index - right.index)
}

const NUMBER_WORDS: Readonly<Record<string, number>> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }
const TOOLS = String.raw`(\d{1,2}|two|three|four|five|six|seven|eight|nine|ten) tool`
/** "Combo Kit", or a count of tools sold as a kit: "2-Tool Kit", "Combo Kit (2-Tool)". "Gen 4 Tool" is no kit, a "Combo Wrench" a hand tool. */
const COMBO = new RegExp(String.raw`\bcombo\b(?! wrench)|\b${TOOLS} (?:combo|kit)\b`)
const TOOL_COUNT = new RegExp(String.raw`\b${TOOLS}\b`)

const STARTER = /\bstarter (?:kit|pack)\b/
const CHARGER = /\bchargers?\b|\bcharging (?:station|dock)\b/
/** A battery word that is not the "battery" of a "battery charger". */
const BATTERY = /\bbatter(?:y|ies)\b(?! chargers?\b)|\bbattey\b/
const PACK = /\bpack\b/

/** A pack sold with a charger, a charger, or a pack. A charger never has a capacity, so a capacity beside one is the pack's. */
function platformKind(text: string): ToolKind | null {
  const hasCapacity = findAmpHours(text).length > 0
  const hasCharger = CHARGER.test(text)
  if (STARTER.test(text) || (hasCharger && (BATTERY.test(text) || hasCapacity))) return 'battery_starter_kit'
  if (hasCharger) return 'charger'
  return BATTERY.test(text) || (hasCapacity && PACK.test(text)) ? 'battery' : null
}

export type KindRead = Readonly<{
  /** Null when the title names no tool, battery or charger. */
  kind: ToolKind | typeof OTHER | null
  /** The tools a combo kit says it holds ("7-Tool Combo Kit"). */
  toolCount: number | null
  /** What the product is when nothing says it is powered; null when it is a power tool whatever its title says. */
  unpowered: ScopeReason | null
  /** A light is a tool only on a battery platform; a flashlight is not one. */
  needsPlatform: boolean
}>

/** A combo kit names no tool at times ("5-Tool Combo Kit w/ Batteries"); one whose own name is a battery's is a pack. */
function kindOf(text: string, distinct: readonly (ToolKind | typeof OTHER)[]): ToolKind | typeof OTHER | null {
  if (distinct.length > 1 || (COMBO.test(text) && (distinct.length > 0 || platformKind(headOf(text)) === null))) return 'combo_kit'
  return distinct[0] ?? platformKind(text)
}

export function readKind(words: string): KindRead {
  const text = kindTextOf(words)
  const named = namedKinds(text)
  const count = COMBO.test(text) ? TOOL_COUNT.exec(text)?.[1] : undefined
  const [first] = named
  return {
    kind: kindOf(text, [...new Set(named.map((entry) => entry.kind))]),
    toolCount: count === undefined ? null : (NUMBER_WORDS[count] ?? Number(count)),
    unpowered: first !== undefined && named.every((entry) => entry.unpowered !== null) ? first.unpowered : null,
    needsPlatform: named.length > 0 && named.every((entry) => entry.kind === 'light' || entry.kind === 'area_light'),
  }
}
