import { UNKNOWN, type CategoryAttributes, type ProfileGroup, type ProfileLabels, type SlotName } from '@/core/profiles/types'
import {
  EQUIVALENT_WATTS,
  MULTIPLE,
  OTHER,
  groupOfSize,
  isBrightnessValue,
  sizeEntryOf,
  type Base,
  type DetailKey,
  type GroupKey,
  type ScopeReason,
  type ShapeFamily,
} from './vocabulary'

/** The words the app uses for light bulbs, their three keys and their values. */

const SHAPE_WORDS: Readonly<Record<ShapeFamily, string>> = {
  a15: 'A15',
  a19: 'A19',
  a21: 'A21',
  a23: 'A23',
  ps25: 'PS25',
  br20: 'BR20',
  br30: 'BR30',
  br40: 'BR40',
  r14: 'R14',
  r20: 'R20',
  r30: 'R30',
  r40: 'R40',
  par16: 'PAR16',
  par20: 'PAR20',
  par30: 'PAR30',
  par30l: 'PAR30 long neck',
  par30s: 'PAR30 short neck',
  par38: 'PAR38',
  mr16: 'MR16',
  b: 'Blunt tip (B)',
  ca: 'Bent tip (CA)',
  f: 'Flame tip (F)',
  g16_5: 'G16.5',
  g25: 'G25',
  g30: 'G30',
  g40: 'G40',
  st19: 'ST19',
}

const BASE_WORDS: Readonly<Record<Base, string>> = { e26: 'E26', e12: 'E12', e17: 'E17', gu10: 'GU10', gu5_3: 'GU5.3', bi_pin: 'GU5.3', outside: 'Other' }

const COLOUR_WORDS: Readonly<Record<string, string>> = {
  '2200k': '2200 K amber',
  '2700k': '2700 K soft white',
  '3000k': '3000 K',
  '3500k': '3500 K',
  '4000k': '4000 K cool white',
  '5000k': '5000 K daylight',
  '6500k': '6500 K daylight',
  tunable: 'Tunable white',
  selectable: 'Selectable white',
  colour_changing: 'Colour changing',
  red: 'Red',
  orange: 'Orange',
  yellow: 'Yellow',
  green: 'Green',
  blue: 'Blue',
  pink: 'Pink',
  purple: 'Purple',
  black_light: 'Black light',
}

const SCOPE_REASON_WORDS: Readonly<Record<ScopeReason, string>> = {
  vehicle_bulb: 'Vehicle bulb',
  flashlight_bulb: 'Flashlight or lantern bulb',
  night_light: 'Night light',
  string_lights: 'String or holiday lights',
  led_strip: 'LED strip or tape',
  heat_lamp: 'Heat lamp',
  grow_light: 'Plant or grow light',
  utility_lamp: 'HID, mogul, corn or panel lamp',
  linear_tube: 'Fluorescent or LED tube',
  accessory: 'Switch, plug, socket or other accessory',
  fixture: 'Fixture or lamp',
  mixed_pack: 'Several kinds in one pack',
  shape_outside_vocabulary: 'Shape or base not compared',
}

const DETAIL_WORDS: Readonly<Record<DetailKey, string>> = {
  lumens: 'Lumens',
  watts: 'Actual watts',
  dimmable: 'Dimmable',
  technology: 'Technology',
  smart: 'Smart',
  life_hours: 'Life (hours)',
  colour_temperature: 'Colour temperature',
  shape: 'Shape code',
  finish: 'Finish',
  feature: 'Feature',
}

/** Looks a value up in a table of words; a value the table lacks is shown as it is, so nothing is hidden. */
const lookUp = (table: Readonly<Record<string, string>>, value: string): string => table[value] ?? value

function sizeWords(value: string): string {
  if (value === MULTIPLE) return 'Several shapes'
  if (value === OTHER) return 'Other shape or base'
  const entry = sizeEntryOf(value)
  if (entry === undefined) return value
  const base = `${BASE_WORDS[entry.base]} base`
  return entry.family === null ? base : `${SHAPE_WORDS[entry.family]}, ${base}`
}

const THREE_WAY = /^(\d+)_(\d+)_(\d+)w$/

function brightnessWords(value: string): string {
  if (!isBrightnessValue(value)) return value
  const three = THREE_WAY.exec(value)
  if (three !== null) return `${three[1]}/${three[2]}/${three[3]} W three-way`
  const watts = Number(value.slice(0, -1))
  return EQUIVALENT_WATTS.includes(watts) ? `${watts} W equivalent` : `${watts} W`
}

const SLOT_WORDS: Readonly<Record<SlotName, (value: string) => string>> = {
  size: sizeWords,
  chemistry: brightnessWords,
  rechargeable: (value) => lookUp(COLOUR_WORDS, value),
}

export const LIGHT_BULB_LABELS: ProfileLabels = {
  name: 'Light bulbs',
  unit: 'bulb',
  units: 'bulbs',
  slots: { size: 'Shape and base', chemistry: 'Brightness', rechargeable: 'Light colour' },
  groupWords: { noun: 'shape', plural: 'shapes', landmark: 'Bulb shapes' },
  value: (slot, value) => (value === UNKNOWN ? 'Unknown' : SLOT_WORDS[slot](value)),
  scopeReason: (reason) => lookUp(SCOPE_REASON_WORDS, reason),
  detail: (key) => lookUp(DETAIL_WORDS, key),
}

const GROUP_WORDS: Readonly<Record<GroupKey, string>> = {
  standard: 'Standard (A shapes)',
  reflector: 'Reflector and flood',
  decorative: 'Decorative and candelabra',
  other: 'Other',
}

/** The overview's groups, in display order. */
export const LIGHT_BULB_GROUPS: readonly ProfileGroup[] = (Object.keys(GROUP_WORDS) as GroupKey[]).map((key) => ({ key, label: GROUP_WORDS[key] }))

export const groupOfLightBulb = (attributes: CategoryAttributes): string | null => groupOfSize(attributes.size.value)
