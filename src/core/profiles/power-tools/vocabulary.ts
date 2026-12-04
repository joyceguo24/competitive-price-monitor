import type { UNKNOWN } from '../types'

/**
 * The closed vocabularies of the power tools profile. Matching reads three
 * keys of the shared record, under the names batteries gave them: `size` is
 * the kind of tool, `chemistry` its voltage class and `rechargeable` what
 * comes in the box. Every key may also be `unknown` (not read) or `other`
 * (read, but outside the list): matching never takes either to equal
 * anything, so neither makes a comparable.
 *
 * A kind is as fine as a buyer compares: a framing nailer is not offered
 * against a pin nailer, nor a tower light against a stick light. Finer
 * differences (chuck size, blade size) are details, shown but not matched.
 */

export const TOOL_KINDS = [
  // Drills and drivers
  'drill_driver',
  'hammer_drill',
  'right_angle_drill',
  'screwdriver',
  'rotary_hammer',
  // Impact tools
  'impact_driver',
  'impact_wrench',
  'ratchet',
  // Saws and cutting tools
  'circular_saw',
  'reciprocating_saw',
  'jigsaw',
  'miter_saw',
  'table_saw',
  'band_saw',
  'chop_saw',
  'oscillating_tool',
  'cut_off_tool',
  // Grinders and sanders
  'angle_grinder',
  'die_grinder',
  'sander',
  'polisher',
  // Nailers and staplers, by the nail they drive
  'framing_nailer',
  'finish_nailer',
  'brad_nailer',
  'pin_nailer',
  'roofing_nailer',
  'stapler',
  // Lights: a tower or tripod light is several times the price of a work light
  'light',
  'area_light',
  // Other tools sold on the battery platforms
  'router',
  'planer',
  'vacuum',
  'inflator',
  'grease_gun',
  'heat_gun',
  // Several tools sold as one
  'combo_kit',
  // The platform itself
  'battery',
  'charger',
  'battery_starter_kit',
] as const
export type ToolKind = (typeof TOOL_KINDS)[number]

/** A value read but outside a key's list: a power tool of another kind, a voltage of another system, a capacity not in the list. */
export const OTHER = 'other'
export type KindValue = ToolKind | typeof OTHER | typeof UNKNOWN

/**
 * Voltage classes. Milwaukee M18 and DeWalt 20V MAX are one class: both are
 * 18 V nominal, "20V MAX" being the pack's peak. FLEXVOLT 60V MAX and 40 V
 * systems are one class. A product made for several (a 12V/20V charger, a
 * FLEXVOLT 20V/60V pack, an M18 tool sold with an M12 one) is `multi_voltage`.
 */
export const VOLTAGE_CLASSES = ['12v', '18_20v', '40_60v', 'multi_voltage', 'corded'] as const
export type VoltageClass = (typeof VOLTAGE_CLASSES)[number]
export type VoltageValue = VoltageClass | typeof OTHER | typeof UNKNOWN

/** A tool sold bare, or with a battery or charger. */
export const KIT_CONTENTS = ['tool_only', 'kit'] as const
export type KitContent = (typeof KIT_CONTENTS)[number]

/**
 * A battery pack's capacity, which is what a pack is compared by: a 5.0 Ah
 * pack with a 5.0 Ah pack. The ratings the two makers sell; any other reads `other`.
 */
export const AMP_HOUR_CLASSES = [
  '1_3ah',
  '1_5ah',
  '1_7ah',
  '2_0ah',
  '2_5ah',
  '3_0ah',
  '4_0ah',
  '5_0ah',
  '6_0ah',
  '8_0ah',
  '9_0ah',
  '10_0ah',
  '12_0ah',
  '15_0ah',
] as const
export type AmpHourClass = (typeof AMP_HOUR_CLASSES)[number]

/** A charger that charges one pack at a time, or several at once: the second is several times the price. */
export const CHARGER_PORTS = ['single_port', 'multi_port'] as const
export type ChargerPorts = (typeof CHARGER_PORTS)[number]

/** The third key: kit contents for a tool, capacity for a battery pack or starter kit, ports for a charger. */
export const BOX_CONTENTS = [...KIT_CONTENTS, ...AMP_HOUR_CLASSES, ...CHARGER_PORTS] as const
export type BoxContent = (typeof BOX_CONTENTS)[number]
export type BoxValue = BoxContent | typeof OTHER | typeof UNKNOWN

/**
 * Why a product is not compared. Outdoor power equipment is left out: Home
 * Depot files it under Outdoors, not Tools, so the tool searches do not
 * return it, and a mower or trimmer is compared by deck or cut width, not by
 * kind and voltage. Air tools and compressors are left out for the same
 * reasons.
 */
export const SCOPE_REASONS = ['accessory', 'hand_tool', 'apparel', 'storage', 'audio', 'outdoor_power', 'air_tool', 'not_a_tool'] as const
export type ScopeReason = (typeof SCOPE_REASONS)[number]

/** Facts shown on a product's page that matching does not read. */
export const DETAIL_KEYS = ['amp_hours', 'brushless', 'chuck_or_drive_size', 'blade_size', 'batteries_included', 'tool_count'] as const
export type DetailKey = (typeof DETAIL_KEYS)[number]

export const isToolKind = (value: string): value is ToolKind => (TOOL_KINDS as readonly string[]).includes(value)

/** A battery pack, or packs sold with a charger: its third key is a capacity. */
export const isBatteryKind = (kind: string): boolean => kind === 'battery' || kind === 'battery_starter_kit'
