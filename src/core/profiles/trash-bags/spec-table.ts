import { canonicalizeText } from '@/core/text/text'
import { findBagType } from './bag-type'
import { capacityOfSpecValue } from './capacity'
import { findClosure } from './closure'
import { detailsOf, findColour, findMaterial, findScent, findThicknessMil, type Details } from './details'
import { countOfSpecValue } from './pack-count'
import type { BagType, Closure } from './vocabulary'

/**
 * Reads the rows of Home Depot's specification table that describe a bag.
 * Row names are the retailer's own and vary between products, so each fact
 * lists the names seen for it. A row that is missing or says nothing
 * readable gives no fact: the next source in precedence is asked instead.
 */

export type SpecFacts = Readonly<{
  /** Capacity keys the capacity row names; empty when there is no readable row. */
  capacities: readonly string[]
  type: BagType | null
  closure: Closure | null
  count: number | null
  details: Details
}>

const CAPACITY_ROWS = ['capacity (gallons)', 'capacity (gal.)', 'capacity (gal)', 'bag capacity (gal.)', 'bag capacity (gallons)', 'trash bag capacity (gal.)', 'capacity']
const TYPE_ROWS = ['bag type', 'trash bag type']
const CLOSURE_ROWS = ['closure type', 'bag closure type', 'closure']
const COUNT_ROWS = ['number of pieces', 'number in package', 'number of bags', 'bag count', 'count']
/** Counts packages, so a value of one is the box, not the bags in it. */
const PACKAGE_ROWS = ['package quantity']
const SCENT_ROWS = ['scent', 'fragrance']
const THICKNESS_ROWS = ['product thickness (mil.)', 'product thickness (mil)', 'thickness (mil.)', 'thickness (mil)', 'bag thickness (mil.)', 'mil thickness']
const COLOUR_ROWS = ['color family', 'color', 'colour', 'bag color']
const MATERIAL_ROWS = ['material', 'bag material']

/** Values that fill a row without stating anything. */
const NOT_STATED: ReadonlySet<string> = new Set(['', 'n/a', 'na', '-', 'varies', 'other', 'assorted'])
/** A free-text detail is kept, at a length a page can show. */
const MAX_DETAIL_LENGTH = 100

type Rows = ReadonlyMap<string, string>

const valuesOf = (rows: Rows, names: readonly string[]): readonly string[] =>
  names.map((name) => rows.get(name)).filter((value): value is string => value !== undefined && !NOT_STATED.has(canonicalizeText(value)))

/** The first row whose value the reader can read. */
const firstRead = <T>(rows: Rows, names: readonly string[], read: (value: string) => T | null): T | null =>
  valuesOf(rows, names)
    .map(read)
    .find((found) => found !== null) ?? null

function countOf(rows: Rows): number | null {
  const pieces = firstRead(rows, COUNT_ROWS, countOfSpecValue)
  const packages = firstRead(rows, PACKAGE_ROWS, countOfSpecValue)
  return pieces ?? (packages !== null && packages > 1 ? packages : null)
}

/** A detail in the profile's words when it has them, else as the table writes it. */
const wordedOr = (find: (value: string) => string | null) => (value: string) => find(value) ?? canonicalizeText(value).slice(0, MAX_DETAIL_LENGTH)

function specDetails(rows: Rows): Details {
  return detailsOf({
    scent: firstRead(rows, SCENT_ROWS, wordedOr(findScent)),
    thickness_mil: firstRead(rows, THICKNESS_ROWS, findThicknessMil),
    colour: firstRead(rows, COLOUR_ROWS, wordedOr(findColour)),
    material: firstRead(rows, MATERIAL_ROWS, wordedOr(findMaterial)),
  })
}

/** A capacity row that names no capacity is no row: the next one is read. */
function capacitiesIn(value: string): readonly string[] | null {
  const found = capacityOfSpecValue(value)
  return found.length === 0 ? null : found
}

const NO_FACTS: SpecFacts = { capacities: [], type: null, closure: null, count: null, details: {} }

export function readSpecTable(specifications: Readonly<Record<string, string>> | null): SpecFacts {
  if (specifications === null) return NO_FACTS
  const rows: Rows = new Map(Object.entries(specifications).map(([name, value]) => [canonicalizeText(name), value] as const))
  return {
    capacities: firstRead(rows, CAPACITY_ROWS, capacitiesIn) ?? [],
    type: firstRead(rows, TYPE_ROWS, findBagType),
    closure: firstRead(rows, CLOSURE_ROWS, findClosure),
    count: countOf(rows),
    details: specDetails(rows),
  }
}
