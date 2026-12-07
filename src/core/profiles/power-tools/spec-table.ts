import { canonicalizeText } from '@/core/text/text'
import { ampHoursFromSpecValue } from './capacity'
import { kitFromWords } from './kit'
import { readKind } from './tool-kind'
import { voltageFromPowerSource, voltageFromSpecValue } from './voltage'
import type { KitContent, OTHER, ToolKind, VoltageValue } from './vocabulary'
import { wordsOf } from './words'

/**
 * Reads the rows of a retailer's specification table that describe a power
 * tool. Home Depot's row names are listed for each fact, with the variants
 * seen beside them. A row that is missing or cannot be read gives no fact,
 * and the next source in precedence is asked.
 */

export type ToolSpecFacts = Readonly<{
  kind: ToolKind | typeof OTHER | null
  voltage: VoltageValue | null
  contents: KitContent | null
  batteriesIncluded: number | null
  ampHours: number | null
  packCount: number | null
  brushless: boolean | null
  chuckOrDriveSize: string | null
}>

const KIND_ROWS = ['tool type', 'tools product type', 'product type']
const VOLTAGE_ROWS = ['voltage (v)', 'voltage', 'battery voltage (v)', 'tool voltage (v)']
const POWER_SOURCE_ROWS = ['power source', 'power type']
const BATTERY_COUNT_ROWS = ['number of batteries included']
const BATTERY_CHARGER_ROWS = ['battery/charger', 'battery and charger']
const INCLUDED_ROWS = ['included', "what's included", 'includes']
const PRODUCT_TYPE_ROWS = ['tools product type']
const AMP_HOUR_ROWS = ['battery amp hours', 'battery amp hours (ah)', 'battery capacity (ah)', 'amp hours (ah)', 'battery amperage hours (ah)']
const PACK_ROWS = ['package quantity', 'number in package', 'pack size']
const MOTOR_ROWS = ['motor type']
const SIZE_ROWS = ['chuck size (in.)', 'chuck size', 'drive size (in.)', 'drive size', 'square drive size (in.)']

const NO_FACTS: ToolSpecFacts = { kind: null, voltage: null, contents: null, batteriesIncluded: null, ampHours: null, packCount: null, brushless: null, chuckOrDriveSize: null }
const WHOLE_NUMBER = /^(\d{1,3})(?:\.0+)?$/

type Rows = ReadonlyMap<string, string>

const valuesOf = (rows: Rows, names: readonly string[]): readonly string[] =>
  names.map((name) => rows.get(name)).filter((value): value is string => value !== undefined && value.trim() !== '')

/** The first row, in the order given, whose value the reader can read. */
const firstRead = <T>(rows: Rows, names: readonly string[], read: (value: string) => T | null): T | null =>
  valuesOf(rows, names).reduce<T | null>((found, value) => found ?? read(value), null)

const wholeNumber = (value: string): number | null => {
  const digits = WHOLE_NUMBER.exec(value.trim())?.[1]
  return digits === undefined ? null : Number(digits)
}
const positive = (value: string): number | null => {
  const count = wholeNumber(value)
  return count !== null && count > 0 ? count : null
}

const contentsOfCount = (count: number | null): KitContent | null => (count === null ? null : count === 0 ? 'tool_only' : 'kit')
const BATTERY_OR_CHARGER = /\bbatter(?:y|ies)\b|\bchargers?\b/
const NOT_INCLUDED = /\bno\b|\bnot included\b|\btool only\b|\bbare\b/

/** "No Battery/Charger Included" or "Battery & Charger Included". */
const contentsOfBatteryCharger = (value: string): KitContent | null => {
  const text = canonicalizeText(value)
  if (NOT_INCLUDED.test(text)) return 'tool_only'
  return /\bincluded\b/.test(text) ? 'kit' : null
}
/** An "Included" row lists the box; a battery or charger in it makes a kit. A list without one may still hold a belt clip. */
const contentsOfIncluded = (value: string): KitContent | null => (BATTERY_OR_CHARGER.test(canonicalizeText(value)) ? 'kit' : null)

function contentsOf(rows: Rows, batteriesIncluded: number | null): KitContent | null {
  return (
    contentsOfCount(batteriesIncluded) ??
    firstRead(rows, BATTERY_CHARGER_ROWS, contentsOfBatteryCharger) ??
    firstRead(rows, INCLUDED_ROWS, contentsOfIncluded) ??
    firstRead(rows, PRODUCT_TYPE_ROWS, (value) => kitFromWords(wordsOf(value)))
  )
}

const brushlessOf = (value: string): boolean | null => {
  const text = canonicalizeText(value)
  if (text.includes('brushless')) return true
  return text.includes('brushed') ? false : null
}

const SIZE = /^(\d+(?:-\d+)?\/\d+|\d+(?:\.\d+)?)\s*(?:in\.?|inch)?$/
/** "1/2" and "1/2 in" both read "1/2 in."; any other wording is kept as written. */
const sizeOf = (value: string): string => {
  const trimmed = value.trim()
  const size = SIZE.exec(trimmed)?.[1]
  return size === undefined ? trimmed : `${size} in.`
}

export function readToolSpecTable(specifications: Readonly<Record<string, string>> | null): ToolSpecFacts {
  if (specifications === null) return NO_FACTS
  const rows: Rows = new Map(Object.entries(specifications).map(([name, value]) => [canonicalizeText(name), value] as const))
  const batteriesIncluded = firstRead(rows, BATTERY_COUNT_ROWS, wholeNumber)
  return {
    kind: firstRead(rows, KIND_ROWS, (value) => readKind(wordsOf(value)).kind),
    voltage: firstRead(rows, VOLTAGE_ROWS, voltageFromSpecValue) ?? firstRead(rows, POWER_SOURCE_ROWS, voltageFromPowerSource),
    contents: contentsOf(rows, batteriesIncluded),
    batteriesIncluded,
    ampHours: firstRead(rows, AMP_HOUR_ROWS, ampHoursFromSpecValue),
    packCount: firstRead(rows, PACK_ROWS, positive),
    brushless: firstRead(rows, MOTOR_ROWS, brushlessOf),
    chuckOrDriveSize: firstRead(rows, SIZE_ROWS, sizeOf),
  }
}
