/**
 * The light bulb profile's vocabulary: the values of its three matching keys,
 * its scope reasons, its detail names and the groups of the overview. Matching
 * compares two values only when they are equal, so a value names one kind of
 * bulb a shopper would take for the other, and nothing coarser.
 *
 * - `size` is the shape and the base together ("a19_e26"). Candle shapes are
 *   kept as families (B, CA, F) because GE names them by tip and base (BC, CAM)
 *   while Home Depot names them B10, B11 or CA10: the same bulbs, either way.
 *   A GU10 bulb is named by its base, which fixes what it fits.
 * - `chemistry` is the brightness in whole watts: an LED bulb's incandescent
 *   equivalent, or an incandescent or halogen bulb's own wattage ("60w"); a
 *   three-way bulb has three ("30_70_100w").
 * - `rechargeable` is the light colour: a class of colour temperatures named by
 *   its usual value ("2700k"), adjustable or changing light, or a fixed colour.
 */

export const SHAPE_FAMILIES = [
  'a15',
  'a19',
  'a21',
  'a23',
  'ps25',
  'br20',
  'br30',
  'br40',
  'r14',
  'r20',
  'r30',
  'r40',
  'par16',
  'par20',
  'par30',
  'par30l',
  'par30s',
  'par38',
  'mr16',
  'b',
  'ca',
  'f',
  'g16_5',
  'g25',
  'g30',
  'g40',
  'st19',
] as const
export type ShapeFamily = (typeof SHAPE_FAMILIES)[number]

/** `bi_pin` is the two-pin base of a 12-volt MR16 (GU5.3); `outside` is any base the profile does not compare (G9, E39, GU24). */
export const BASES = ['e26', 'e12', 'e17', 'gu10', 'gu5_3', 'bi_pin', 'outside'] as const
export type Base = (typeof BASES)[number]

export const GROUP_KEYS = ['standard', 'reflector', 'decorative', 'other'] as const
export type GroupKey = (typeof GROUP_KEYS)[number]

type SizeEntry = Readonly<{ value: string; family: ShapeFamily | null; base: Base; group: GroupKey }>

const entry = (family: ShapeFamily | null, base: Base, group: GroupKey, value = `${family}_${base}`): SizeEntry => ({ value, family, base, group })

/** Every shape and base pair the profile compares. Several pairs may name one size: an MR16 or PAR16 on a GU10 base is a GU10 bulb. */
export const SIZE_ENTRIES: readonly SizeEntry[] = [
  entry('a15', 'e26', 'standard'),
  entry('a15', 'e12', 'standard'),
  entry('a15', 'e17', 'standard'),
  entry('a19', 'e26', 'standard'),
  entry('a21', 'e26', 'standard'),
  entry('a23', 'e26', 'standard'),
  entry('ps25', 'e26', 'standard'),
  entry('br20', 'e26', 'reflector'),
  entry('br30', 'e26', 'reflector'),
  entry('br40', 'e26', 'reflector'),
  entry('r14', 'e17', 'reflector'),
  entry('r14', 'e26', 'reflector'),
  entry('r20', 'e26', 'reflector'),
  entry('r30', 'e26', 'reflector'),
  entry('r40', 'e26', 'reflector'),
  entry('par16', 'e26', 'reflector'),
  entry('par20', 'e26', 'reflector'),
  entry('par30', 'e26', 'reflector'),
  entry('par30l', 'e26', 'reflector'),
  entry('par30s', 'e26', 'reflector'),
  entry('par38', 'e26', 'reflector'),
  entry('mr16', 'gu5_3', 'reflector'),
  entry('mr16', 'bi_pin', 'reflector', 'mr16_gu5_3'),
  entry(null, 'gu10', 'reflector', 'gu10'),
  entry('mr16', 'gu10', 'reflector', 'gu10'),
  entry('par16', 'gu10', 'reflector', 'gu10'),
  entry('b', 'e12', 'decorative'),
  entry('b', 'e26', 'decorative'),
  entry('ca', 'e12', 'decorative'),
  entry('ca', 'e26', 'decorative'),
  entry('f', 'e12', 'decorative'),
  entry('f', 'e26', 'decorative'),
  entry('g16_5', 'e12', 'decorative'),
  entry('g16_5', 'e26', 'decorative'),
  entry('g25', 'e26', 'decorative'),
  entry('g30', 'e26', 'decorative'),
  entry('g40', 'e26', 'decorative'),
  entry('st19', 'e26', 'decorative'),
]

export const SIZE_VALUES: readonly string[] = [...new Set(SIZE_ENTRIES.map((each) => each.value))]

/** Several shapes in one pack, and one shape or base outside the vocabulary. Neither names one size, so neither is ever matched. */
export const MULTIPLE = 'multiple'
export const OTHER = 'other'

/**
 * The base nearly every bulb of a shape has, for a title that names the shape
 * alone. Shapes sold on several bases (B, CA, F, G16.5, PAR16, MR16, R14) have none.
 */
export const USUAL_BASE: Readonly<Partial<Record<ShapeFamily, Base>>> = Object.fromEntries(
  (['a15', 'a19', 'a21', 'a23', 'ps25', 'br20', 'br30', 'br40', 'r20', 'r30', 'r40', 'par20', 'par30', 'par30l', 'par30s', 'par38', 'g25', 'g30', 'g40', 'st19'] as const).map(
    (family) => [family, 'e26'] as const,
  ),
)

export const isKnownSize = (value: string): boolean => SIZE_VALUES.includes(value)

/** The size of a shape on a base, or null when the profile does not compare that pair. */
export const composeSize = (family: ShapeFamily | null, base: Base): string | null =>
  SIZE_ENTRIES.find((each) => each.family === family && each.base === base)?.value ?? null

export const sizeEntryOf = (value: string): SizeEntry | undefined => SIZE_ENTRIES.find((each) => each.value === value)

export function groupOfSize(value: string): GroupKey | null {
  if (value === OTHER || value === MULTIPLE) return 'other'
  return sizeEntryOf(value)?.group ?? null
}

/** The equivalents LED bulbs are sold as. A bare LED wattage counts as an equivalent only when it is one of these. */
export const EQUIVALENT_WATTS: readonly number[] = [15, 20, 25, 35, 40, 45, 50, 60, 65, 75, 85, 90, 100, 120, 125, 150, 200, 250, 300]

const BRIGHTNESS_VALUE = /^(?:[1-9]\d{0,2}|[1-9]\d{0,2}_[1-9]\d{0,2}_[1-9]\d{0,2})w$/

export const wattsValue = (watts: number): string => `${watts}w`
export const threeWayValue = (watts: readonly number[]): string => `${watts.join('_')}w`
export const isBrightnessValue = (value: string): boolean => BRIGHTNESS_VALUE.test(value)

/** Classes of colour temperature, by the value each is sold as; a stated Kelvin value falls in one. */
export const KELVIN_CLASSES: readonly Readonly<{ value: string; min: number; max: number }>[] = [
  { value: '2200k', min: 1700, max: 2449 },
  { value: '2700k', min: 2450, max: 2850 },
  { value: '3000k', min: 2851, max: 3249 },
  { value: '3500k', min: 3250, max: 3749 },
  { value: '4000k', min: 3750, max: 4499 },
  { value: '5000k', min: 4500, max: 5749 },
  { value: '6500k', min: 5750, max: 7500 },
]

export const FIXED_COLOURS = ['red', 'orange', 'yellow', 'green', 'blue', 'pink', 'purple'] as const

export const COLOUR_VALUES: readonly string[] = [...KELVIN_CLASSES.map((each) => each.value), 'tunable', 'selectable', 'colour_changing', ...FIXED_COLOURS, 'black_light']

export const isColourValue = (value: string): boolean => COLOUR_VALUES.includes(value)

/** Why a product is not compared. Only positive reasons: a product is in scope unless one applies. */
export const SCOPE_REASONS = [
  'vehicle_bulb',
  'flashlight_bulb',
  'night_light',
  'string_lights',
  'led_strip',
  'heat_lamp',
  'grow_light',
  'utility_lamp',
  'linear_tube',
  'accessory',
  'fixture',
  'mixed_pack',
  'shape_outside_vocabulary',
] as const
export type ScopeReason = (typeof SCOPE_REASONS)[number]

/**
 * Facts kept beside the three keys, shown on the product's page and never matched. The finish (clear, frosted,
 * amber glass) is one of them although it tells two bulbs of one line apart: no key holds it.
 */
export const DETAIL_KEYS = ['lumens', 'watts', 'dimmable', 'technology', 'smart', 'life_hours', 'colour_temperature', 'shape', 'finish', 'feature'] as const
export type DetailKey = (typeof DETAIL_KEYS)[number]
