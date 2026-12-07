import { canonicalizeText } from '../text/text'
import { findCapacityMah, findChemistry, findRechargeable, type ChemistryFound } from './chemistry'
import { sizesFromSpecValue, type SizesFound } from './size'
import type { Rechargeable } from './types'

/**
 * Reads the rows of a retailer's specification table that describe the
 * battery. Row names differ by retailer, so each fact lists the names seen
 * for it. A row that is missing or cannot be read gives no fact: the next
 * source in precedence is asked instead.
 */

export type SpecFacts = Readonly<{
  /** Null when the table has no size row. */
  sizes: SizesFound | null
  packCount: number | null
  chemistry: ChemistryFound
  rechargeable: Rechargeable
  capacityMah: number | null
}>

const SIZE_ROWS = ['battery size']
const COUNT_ROWS = ['number in package', 'package quantity']
const CHEMISTRY_ROWS = ['cell type', 'battery power type', 'battery chemistry']
const RECHARGEABLE_ROWS = ['rechargeable']
const CAPACITY_ROWS = ['battery capacity (mah)']

const NO_FACTS: SpecFacts = { sizes: null, packCount: null, chemistry: 'unknown', rechargeable: 'unknown', capacityMah: null }
const WHOLE_NUMBER = /^(\d{1,4})(?:\.0+)?$/

type Rows = ReadonlyMap<string, string>

const valuesOf = (rows: Rows, names: readonly string[]): readonly string[] =>
  names.map((name) => rows.get(name)).filter((value): value is string => value !== undefined && value.trim() !== '')

/** A size row that names nothing readable is the same as no size row. */
const statedSizes = (found: SizesFound): SizesFound | null => (found.sizes.length === 0 && !found.hasOther ? null : found)

function countOf(rows: Rows): number | null {
  const [value] = valuesOf(rows, COUNT_ROWS)
  const digits = value?.trim().match(WHOLE_NUMBER)?.[1]
  const count = digits === undefined ? 0 : Number(digits)
  return count > 0 ? count : null
}

function rechargeableOf(rows: Rows): Rechargeable {
  // A dedicated row first; otherwise a chemistry row may say it ("Rechargeable NiMH").
  const stated = [...valuesOf(rows, RECHARGEABLE_ROWS), ...valuesOf(rows, CHEMISTRY_ROWS)].map(findRechargeable)
  return stated.find((value) => value !== 'unknown') ?? 'unknown'
}

export function readSpecTable(specifications: Readonly<Record<string, string>> | null): SpecFacts {
  if (specifications === null) return NO_FACTS
  const rows: Rows = new Map(Object.entries(specifications).map(([name, value]) => [canonicalizeText(name), value] as const))
  const [sizeValue] = valuesOf(rows, SIZE_ROWS)
  const [capacityValue] = valuesOf(rows, CAPACITY_ROWS)
  return {
    sizes: sizeValue === undefined ? null : statedSizes(sizesFromSpecValue(sizeValue)),
    packCount: countOf(rows),
    chemistry:
      valuesOf(rows, CHEMISTRY_ROWS)
        .map(findChemistry)
        .find((found) => found !== 'unknown') ?? 'unknown',
    rechargeable: rechargeableOf(rows),
    capacityMah: capacityValue === undefined ? null : findCapacityMah(capacityValue),
  }
}
