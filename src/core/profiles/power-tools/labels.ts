import type { CategoryAttributes, ProfileGroup, ProfileLabels, SlotName } from '../types'
import type { ChargerPorts, DetailKey, KitContent, ScopeReason, ToolKind, VoltageClass } from './vocabulary'
import { OTHER } from './vocabulary'

/**
 * The words the pages use for this profile: its name, its unit, its three
 * keys and their values, why a product is set aside, and its detail names.
 * The third key holds a tool's kit, a pack's capacity or a charger's ports,
 * so its values say which ("Kit", "5.0 Ah", "Several ports").
 */

const KIND_WORDS: Readonly<Record<ToolKind | typeof OTHER, string>> = {
  drill_driver: 'Drill/driver',
  hammer_drill: 'Hammer drill',
  right_angle_drill: 'Right-angle drill',
  screwdriver: 'Screwdriver or screw gun',
  rotary_hammer: 'Rotary hammer',
  impact_driver: 'Impact driver',
  impact_wrench: 'Impact wrench',
  ratchet: 'Ratchet',
  circular_saw: 'Circular saw',
  reciprocating_saw: 'Reciprocating saw',
  jigsaw: 'Jigsaw',
  miter_saw: 'Mitre saw',
  table_saw: 'Table saw',
  band_saw: 'Band saw',
  chop_saw: 'Chop saw',
  oscillating_tool: 'Oscillating tool',
  cut_off_tool: 'Cut-off tool',
  angle_grinder: 'Angle grinder',
  die_grinder: 'Die grinder',
  sander: 'Sander',
  polisher: 'Polisher',
  framing_nailer: 'Framing nailer',
  finish_nailer: 'Finish nailer',
  brad_nailer: 'Brad nailer',
  pin_nailer: 'Pin nailer',
  roofing_nailer: 'Roofing nailer',
  stapler: 'Stapler',
  router: 'Router',
  planer: 'Planer',
  light: 'Light',
  area_light: 'Tower or area light',
  vacuum: 'Vacuum',
  inflator: 'Inflator',
  grease_gun: 'Grease gun',
  heat_gun: 'Heat gun',
  combo_kit: 'Combo kit',
  battery: 'Battery pack',
  charger: 'Charger',
  battery_starter_kit: 'Battery and charger',
  other: 'Other tool',
}

const VOLTAGE_WORDS: Readonly<Record<VoltageClass | typeof OTHER, string>> = {
  '12v': '12 V',
  '18_20v': '18–20 V',
  '40_60v': '40–60 V',
  multi_voltage: 'Several voltages',
  corded: 'Corded',
  other: 'Other voltage',
}

const BOX_WORDS: Readonly<Record<KitContent | ChargerPorts | typeof OTHER, string>> = {
  tool_only: 'Tool only',
  kit: 'Kit',
  single_port: 'Single port',
  multi_port: 'Several ports',
  other: 'Other',
}

const AMP_HOUR_CLASS = /^(\d{1,2})_(\d)ah$/
const SLOT_WORDS: Readonly<Record<SlotName, Readonly<Record<string, string>>>> = { size: KIND_WORDS, chemistry: VOLTAGE_WORDS, rechargeable: BOX_WORDS }

/** A table's own entry: a stored value such as "constructor" is not one of its words. */
const ownWords = (table: Readonly<Record<string, string>>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined)

function valueWords(slot: SlotName, value: string): string {
  if (value === 'unknown') return 'Unknown'
  const words = ownWords(SLOT_WORDS[slot], value)
  if (words !== undefined) return words
  const ampHours = slot === 'rechargeable' ? AMP_HOUR_CLASS.exec(value) : null
  // A value outside the vocabulary (from another version) is shown as it is stored.
  return ampHours === null ? value : `${ampHours[1]}.${ampHours[2]} Ah`
}

const SCOPE_REASON_WORDS: Readonly<Record<ScopeReason, string>> = {
  accessory: 'Accessory or part',
  hand_tool: 'Hand tool or meter',
  apparel: 'Clothing or safety gear',
  storage: 'Storage',
  audio: 'Radio or speaker',
  outdoor_power: 'Outdoor power equipment',
  air_tool: 'Air tool or compressor',
  not_a_tool: 'Not a tool',
}

const DETAIL_WORDS: Readonly<Record<DetailKey, string>> = {
  amp_hours: 'Amp-hours',
  brushless: 'Brushless motor',
  chuck_or_drive_size: 'Chuck or drive size',
  blade_size: 'Blade or disc size',
  batteries_included: 'Batteries included',
  tool_count: 'Tools in the kit',
}

const wordsOrKey = (table: Readonly<Record<string, string>>, key: string): string => ownWords(table, key) ?? key

export const POWER_TOOL_LABELS: ProfileLabels = {
  name: 'Power tools',
  unit: 'item',
  units: 'items',
  slots: { size: 'Tool', chemistry: 'Voltage class', rechargeable: 'Kit or bare tool' },
  groupWords: { noun: 'kind of tool', plural: 'kinds of tool', landmark: 'Kinds of tool' },
  value: valueWords,
  scopeReason: (reason) => wordsOrKey(SCOPE_REASON_WORDS, reason),
  detail: (key) => wordsOrKey(DETAIL_WORDS, key),
}

type GroupKey = 'drills_drivers' | 'impact_tools' | 'saws' | 'grinders_sanders' | 'nailers_staplers' | 'lights' | 'other_tools' | 'combo_kits' | 'batteries_chargers'

/** The Compare page's overview groups, in display order. */
export const POWER_TOOL_GROUPS: readonly (ProfileGroup & Readonly<{ key: GroupKey }>)[] = [
  { key: 'drills_drivers', label: 'Drills and drivers' },
  { key: 'impact_tools', label: 'Impact tools' },
  { key: 'saws', label: 'Saws and cutting tools' },
  { key: 'grinders_sanders', label: 'Grinders and sanders' },
  { key: 'nailers_staplers', label: 'Nailers and staplers' },
  { key: 'lights', label: 'Lights' },
  { key: 'other_tools', label: 'Other tools' },
  { key: 'combo_kits', label: 'Combo kits' },
  { key: 'batteries_chargers', label: 'Batteries and chargers' },
]

const GROUP_OF_KIND: Readonly<Record<ToolKind | typeof OTHER, GroupKey>> = {
  drill_driver: 'drills_drivers',
  hammer_drill: 'drills_drivers',
  right_angle_drill: 'drills_drivers',
  screwdriver: 'drills_drivers',
  rotary_hammer: 'drills_drivers',
  impact_driver: 'impact_tools',
  impact_wrench: 'impact_tools',
  ratchet: 'impact_tools',
  circular_saw: 'saws',
  reciprocating_saw: 'saws',
  jigsaw: 'saws',
  miter_saw: 'saws',
  table_saw: 'saws',
  band_saw: 'saws',
  chop_saw: 'saws',
  oscillating_tool: 'saws',
  cut_off_tool: 'saws',
  angle_grinder: 'grinders_sanders',
  die_grinder: 'grinders_sanders',
  sander: 'grinders_sanders',
  polisher: 'grinders_sanders',
  framing_nailer: 'nailers_staplers',
  finish_nailer: 'nailers_staplers',
  brad_nailer: 'nailers_staplers',
  pin_nailer: 'nailers_staplers',
  roofing_nailer: 'nailers_staplers',
  stapler: 'nailers_staplers',
  light: 'lights',
  area_light: 'lights',
  router: 'other_tools',
  planer: 'other_tools',
  vacuum: 'other_tools',
  inflator: 'other_tools',
  grease_gun: 'other_tools',
  heat_gun: 'other_tools',
  other: 'other_tools',
  combo_kit: 'combo_kits',
  battery: 'batteries_chargers',
  charger: 'batteries_chargers',
  battery_starter_kit: 'batteries_chargers',
}

const GROUP_BY_KIND: ReadonlyMap<string, GroupKey> = new Map(Object.entries(GROUP_OF_KIND))

/** The group of a product's kind; null when its kind could not be read. */
export const powerToolGroupOf = (attributes: CategoryAttributes): string | null => GROUP_BY_KIND.get(attributes.size.value) ?? null
