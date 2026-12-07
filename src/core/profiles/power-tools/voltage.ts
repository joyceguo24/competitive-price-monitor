import { canonicalizeText } from '@/core/text/text'
import { OTHER, type VoltageValue } from './vocabulary'

/**
 * The voltage class (the `chemistry` key): which battery platform a tool runs
 * on, or `corded`. Read from the platform's name (M12, M18) or a voltage
 * ("20V MAX", "18-Volt"). A product naming several classes serves several
 * platforms and is `multi_voltage`. A tool named both cordless and corded
 * ("Cordless/Corded Wet-Dry Vacuum") runs on its battery class.
 */

const PLATFORMS: readonly (readonly [RegExp, VoltageValue])[] = [
  [/\bm12\b/, '12v'],
  [/\bm18\b/, '18_20v'],
  [/\bm4\b/, OTHER],
  [/\bmx fuel\b/, OTHER],
]
const VOLTS = /(?<![\d.])(\d{1,3}(?:\.\d)?) ?v(?:olts?)?\b( max)?/g
/** "20/60V MAX", "12/20V MAX": two classes written with one "V". */
const VOLT_PAIR = /\b(12|18|20) (20|60) ?v(?:olts?)?\b( max)?/g
/** A motor's amps ("15 Amp") say a tool is corded; a pack's amp-hours and a charger's amps do not. */
const CORDED_WORDS = /\bcorded\b|\bac dc\b|\belectric\b|(?<![\d.])\d{1,2}(?:\.\d)? ?amps?\b(?! hours?)/

/** DeWalt's "120V MAX" is two FLEXVOLT packs; a plain 120 V is the mains. */
function classOfVolts(volts: number, isMax: boolean): VoltageValue {
  if (volts === 120) return isMax ? '40_60v' : 'corded'
  if (volts === 10.8 || volts === 12) return '12v'
  if (volts === 18 || volts === 20) return '18_20v'
  return volts >= 40 && volts <= 60 ? '40_60v' : OTHER
}

const isPlatformKind = (kind: string | null): boolean => kind === 'battery' || kind === 'charger' || kind === 'battery_starter_kit'

function settle(classes: readonly VoltageValue[], isCorded: boolean): VoltageValue | null {
  const onBattery = [...new Set(classes.filter((value) => value !== 'corded'))]
  if (onBattery.length > 1) return 'multi_voltage'
  const [only] = onBattery
  if (only !== undefined) return only
  return isCorded || classes.includes('corded') ? 'corded' : null
}

/** The class a title's words name, for a product of the given kind; null when they name none. */
export function voltageFromWords(words: string, kind: string | null): VoltageValue | null {
  const fromPlatforms = PLATFORMS.filter(([pattern]) => pattern.test(words)).map(([, value]) => value)
  const fromVolts = [...words.matchAll(VOLTS)].map((match) => classOfVolts(Number(match[1]), match[2] !== undefined))
  const fromPairs = [...words.matchAll(VOLT_PAIR)].map((match) => classOfVolts(Number(match[1]), false))
  return settle([...fromPlatforms, ...fromVolts, ...fromPairs], !isPlatformKind(kind) && CORDED_WORDS.test(words))
}

const LINE_VOLTAGE: ReadonlyMap<string, VoltageValue> = new Map<string, VoltageValue>([
  ['mx_fuel', OTHER],
  ['m18_fuel', '18_20v'],
  ['m18_forge', '18_20v'],
  ['m18_high_output', '18_20v'],
  ['m18', '18_20v'],
  ['m12_fuel', '12v'],
  ['m12_high_output', '12v'],
  ['m12', '12v'],
  ['20v_max_xr', '18_20v'],
  ['20v_max_atomic', '18_20v'],
  ['20v_max', '18_20v'],
  ['powerstack', '18_20v'],
  ['12v_max_xtreme', '12v'],
  ['12v_max', '12v'],
])

/**
 * The class a product line fixes. FLEXVOLT packs and chargers serve both 20V
 * MAX and 60V MAX tools. A FLEXVOLT tool's title names its 60V MAX; one that
 * says only "FLEXVOLT" may be a 20V MAX kit sold with a FLEXVOLT pack, so the
 * line says nothing about a tool.
 */
export function voltageOfLine(lineKey: string | null, kind: string): VoltageValue | null {
  if (lineKey === 'flexvolt') return isPlatformKind(kind) ? 'multi_voltage' : null
  return lineKey === null ? null : (LINE_VOLTAGE.get(lineKey) ?? null)
}

const SPEC_NUMBER = /\d{1,3}(?:\.\d+)?/g

/** A voltage row ("18", "20/60"). In a table a plain 120 is the mains. */
export function voltageFromSpecValue(value: string): VoltageValue | null {
  const volts = canonicalizeText(value).match(SPEC_NUMBER) ?? []
  return settle(
    volts.map((each) => classOfVolts(Number(each), false)),
    false,
  )
}

/** A power source row: "Corded Electric" is corded; a battery says nothing about which one. */
export const voltageFromPowerSource = (value: string): VoltageValue | null => (/\bcorded\b/.test(canonicalizeText(value)) ? 'corded' : null)
