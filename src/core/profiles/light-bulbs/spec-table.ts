import { canonicalizeText } from '@/core/text/text'
import { findTechnology, type Technology } from './brightness'
import { colourOfSpecValue, findKelvin } from './colour'
import { findShape, type ShapeFound } from './shape'
import { isBrightnessValue, threeWayValue, wattsValue } from './vocabulary'

/**
 * Reads the rows of a retailer's specification table that describe a bulb.
 * Row names differ by retailer, so each fact lists the names seen for it
 * (Home Depot's first). A row that is missing or cannot be read gives no fact,
 * and the next source in precedence is asked instead.
 */

export type SpecFacts = Readonly<{
  /** Null when the table has no shape or base row, or one that says nothing readable. */
  size: ShapeFound | null
  brightness: string | null
  actualWatts: number | null
  lumens: number | null
  colour: string | null
  kelvin: number | null
  packCount: number | null
  technology: Technology | null
  dimmable: 'yes' | 'no' | null
  lifeHours: number | null
  /** The shape code of the shape row, kept as a detail even when the size cannot be settled. */
  shapeCode: string | null
}>

const SHAPE_ROWS = ['bulb shape code', 'light bulb shape code', 'bulb shape']
const BASE_ROWS = ['bulb base code', 'bulb base', 'bulb base type', 'light bulb base code', 'base type', 'base code']
const EQUIVALENT_ROWS = ['incandescent equivalent wattage (w)', 'incandescent equivalent wattage', 'equivalent wattage (w)', 'equivalent wattage']
const WATTAGE_ROWS = ['bulb wattage (watts)', 'bulb wattage (w)', 'wattage (watts)', 'wattage (w)', 'light bulb wattage (watts)', 'actual wattage (w)']
const LUMEN_ROWS = ['brightness (lumens)', 'light output (lumens)', 'lumens']
const COLOUR_ROWS = ['color temperature (k)', 'color temperature', 'colour temperature', 'light color']
const COUNT_ROWS = ['package quantity', 'number in package', 'number of bulbs included', 'bulbs per package']
const TECHNOLOGY_ROWS = ['bulb type', 'light bulb type', 'light source', 'bulb technology']
const DIMMABLE_ROWS = ['dimmable']
const LIFE_ROWS = ['average life (hours)', 'life hours', 'bulb life (hours)', 'rated life (hours)', 'life (hours)']

const NO_FACTS: SpecFacts = {
  size: null,
  brightness: null,
  actualWatts: null,
  lumens: null,
  colour: null,
  kelvin: null,
  packCount: null,
  technology: null,
  dimmable: null,
  lifeHours: null,
  shapeCode: null,
}

type Rows = ReadonlyMap<string, string>

const valuesOf = (rows: Rows, names: readonly string[]): readonly string[] =>
  names.map((name) => rows.get(name)).filter((value): value is string => value !== undefined && value.trim() !== '')

const firstOf = <T>(values: readonly string[], read: (value: string) => T | null): T | null =>
  values.map(read).find((found): found is T => found !== null) ?? null

/** A positive number opening the value: "15,000" hours, "7.2" watts. */
function numberOf(value: string): number | null {
  const digits = value.replace(/,/g, '').trim().match(/^(\d+(?:\.\d+)?)(?![\d.])/)?.[1]
  const number = digits === undefined ? 0 : Number(digits)
  return number > 0 ? number : null
}

const wholeNumberOf = (value: string): number | null => {
  const number = numberOf(value)
  return number !== null && Number.isInteger(number) ? number : null
}

const THREE_WAY = /^(\d{1,3})\s?\/\s?(\d{1,3})\s?\/\s?(\d{1,3})(?:\s?w(?:atts?)?)?$/

function equivalentOf(value: string): string | null {
  const canonical = canonicalizeText(value)
  const three = THREE_WAY.exec(canonical)
  const watts = three === null ? wholeNumberOf(canonical) : null
  const found = three === null ? (watts === null ? null : wattsValue(watts)) : threeWayValue([three[1], three[2], three[3]].map(Number))
  return found !== null && isBrightnessValue(found) ? found : null
}

function dimmableOf(value: string): 'yes' | 'no' | null {
  const canonical = canonicalizeText(value)
  if (/\bnon\b|\bnon-|\bnot\b|^no$/.test(canonical)) return 'no'
  return /dimmable|^yes$/.test(canonical) ? 'yes' : null
}

function sizeOf(rows: Rows): Pick<SpecFacts, 'size' | 'shapeCode'> {
  const [shape] = valuesOf(rows, SHAPE_ROWS)
  const [base] = valuesOf(rows, BASE_ROWS)
  if (shape === undefined && base === undefined) return { size: null, shapeCode: null }
  const found = findShape(`${shape ?? ''} ${base ?? ''}`)
  return { size: found.value === null ? null : found, shapeCode: found.code }
}

/** An incandescent or halogen bulb's own wattage is its brightness; an LED bulb's is not. */
function brightnessOf(rows: Rows, technology: Technology | null, actualWatts: number | null): string | null {
  const equivalent = firstOf(valuesOf(rows, EQUIVALENT_ROWS), equivalentOf)
  if (equivalent !== null) return equivalent
  const burnsItsWattage = technology === 'incandescent' || technology === 'halogen'
  return burnsItsWattage && actualWatts !== null && Number.isInteger(actualWatts) ? wattsValue(actualWatts) : null
}

export function readSpecTable(specifications: Readonly<Record<string, string>> | null): SpecFacts {
  if (specifications === null) return NO_FACTS
  const rows: Rows = new Map(Object.entries(specifications).map(([name, value]) => [canonicalizeText(name), value] as const))
  const technology = firstOf(valuesOf(rows, TECHNOLOGY_ROWS), findTechnology)
  const actualWatts = firstOf(valuesOf(rows, WATTAGE_ROWS), numberOf)
  const colourRows = valuesOf(rows, COLOUR_ROWS)
  return {
    ...sizeOf(rows),
    brightness: brightnessOf(rows, technology, actualWatts),
    actualWatts,
    lumens: firstOf(valuesOf(rows, LUMEN_ROWS), wholeNumberOf),
    colour: firstOf(colourRows, (value) => colourOfSpecValue(value, technology)),
    kelvin: firstOf(colourRows, findKelvin),
    packCount: firstOf(valuesOf(rows, COUNT_ROWS), wholeNumberOf),
    technology,
    dimmable: firstOf(valuesOf(rows, DIMMABLE_ROWS), dimmableOf),
    lifeHours: firstOf(valuesOf(rows, LIFE_ROWS), wholeNumberOf),
  }
}
