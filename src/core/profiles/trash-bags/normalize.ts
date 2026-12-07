import type { Attribute, AttributeSource, NormalizeInput } from '@/core/normalize/types'
import { normalizeModelNumber } from '@/core/text/text'
import { type CategoryAttributes, type CategoryNormalized, UNKNOWN } from '../types'
import { findBagType, typeOfCapacity } from './bag-type'
import { resolveBrand, resolveLine } from './brands'
import { capacityInTitle, capacitySaid } from './capacity'
import { closureOfType, findClosure } from './closure'
import { detailsOfTitle } from './details'
import { findBagCount } from './pack-count'
import { decideScope } from './scope'
import { readSpecTable, type SpecFacts } from './spec-table'
import { MULTIPLE } from './vocabulary'

/**
 * Turns a trash bag's title and specification table into its attribute
 * record, after the batteries' normalizer (`src/core/normalize/normalize.ts`).
 * Pure and deterministic: no network, no clock.
 *
 * Sources are asked in precedence order: specification table, structured
 * data, title, then the inferences that only fill a gap. The first source with
 * a value wins, and a later one that says something different is recorded as
 * a conflict, never used. Two inferences fill gaps: a capacity implies a
 * general type (`size_code`: 13 gallons is a kitchen bag), and a paper lawn
 * bag has no closure (`chemistry`: from the type, as an alkaline cell does not
 * recharge).
 */

/** Only this much of a title is read: real titles are under 200 characters, and the cap bounds the time a malformed one takes. */
export const MAX_TITLE_LENGTH = 1_000

type Candidate<T> = Readonly<{ value: T; source: AttributeSource }>

const candidate = <T>(value: T | null, source: AttributeSource): Candidate<T> | null => (value === null ? null : { value, source })

/** The first candidate is kept. The first later one that differs is the conflict. */
function resolve<T>(candidates: readonly (Candidate<T> | null)[], unknown: T): Attribute<T> {
  const stated = candidates.filter((entry): entry is Candidate<T> => entry !== null)
  const [kept] = stated
  if (kept === undefined) return { value: unknown, source: 'none', conflict: null }
  return { value: kept.value, source: kept.source, conflict: stated.find((entry) => entry.value !== kept.value) ?? null }
}

type Clues = Readonly<{ title: string; spec: SpecFacts; packQuantity: number | null }>

const sizeOf = ({ title, spec }: Clues): Attribute<string> =>
  resolve<string>([candidate(capacitySaid(spec.capacities), 'spec_table'), candidate(capacityInTitle(title), 'title')], UNKNOWN)

/** The types a capacity can contradict: the general ones it implies. A recycling or compactor bag comes in any size. */
const GENERAL_TYPES: ReadonlySet<string> = new Set(['small', 'kitchen', 'large'])

function typeOf({ title, spec }: Clues, size: string): Attribute<string> {
  const stated = resolve<string>([candidate(spec.type, 'spec_table'), candidate(findBagType(title), 'title')], UNKNOWN)
  const implied = typeOfCapacity(size)
  if (implied === null) return stated
  if (stated.value === UNKNOWN) return { value: implied, source: 'size_code', conflict: null }
  const isContradicted = stated.conflict === null && GENERAL_TYPES.has(stated.value) && stated.value !== implied
  return isContradicted ? { ...stated, conflict: { value: implied, source: 'size_code' } } : stated
}

function closureOf({ title, spec }: Clues, type: string): Attribute<string> {
  const stated = resolve<string>([candidate(spec.closure, 'spec_table'), candidate(findClosure(title), 'title')], UNKNOWN)
  const implied = closureOfType(type)
  return stated.value === UNKNOWN && implied !== null ? { value: implied, source: 'chemistry', conflict: null } : stated
}

/** A retailer's package quantity of one counts the box, not the bags in it, so it says nothing about bags. */
const bagsInQuantity = (quantity: number | null): number | null => (quantity !== null && Number.isInteger(quantity) && quantity > 1 ? quantity : null)

function packCountOf({ title, spec, packQuantity }: Clues): Attribute<number | null> {
  const inTitle = findBagCount(title)
  const stated = resolve<number | null>(
    [candidate(spec.count, 'spec_table'), candidate(bagsInQuantity(packQuantity), 'structured_data'), candidate(inTitle.kind === 'count' ? inTitle.value : null, 'title')],
    null,
  )
  if (inTitle.kind !== 'ambiguous') return stated
  // The title gives several readings. If none of them is the stated count, the title disagrees; its largest reading is recorded.
  const largest = inTitle.values.at(-1)
  const isDisagreeing = stated.value !== null && stated.conflict === null && largest !== undefined && !inTitle.values.includes(stated.value)
  return isDisagreeing ? { ...stated, conflict: { value: largest, source: 'title' } } : stated
}

function attributesOf(input: NormalizeInput): CategoryAttributes {
  const clues: Clues = { title: input.title, spec: readSpecTable(input.specifications), packQuantity: input.packQuantity }
  const brand = resolveBrand(input.brandRaw, input.title)
  const line = brand.is_known ? resolveLine(brand.value, input.title) : null
  const size = sizeOf(clues)
  const type = typeOf(clues, size.value)
  const closure = closureOf(clues, type.value)
  const packCount = packCountOf(clues)
  return {
    schema_version: 2,
    profile: 'trash_bags',
    size,
    chemistry: type,
    rechargeable: closure,
    pack_count: packCount,
    brand,
    product_line: { value: line?.key ?? null, source: line === null ? 'none' : 'title' },
    performance_tier: line?.tier ?? 'unknown',
    capacity_mah: { value: null, source: 'none' },
    is_multi_size: size.value === MULTIPLE,
    attribute_conflict: [size, type, closure, packCount].some((attribute) => attribute.conflict !== null),
    // The table's facts win over the title's, as they do for the keys.
    details: { ...detailsOfTitle(input.title), ...clues.spec.details },
  }
}

const isKnownCapacity = (size: string): boolean => size !== UNKNOWN && size !== MULTIPLE

export function normalizeTrashBag(given: NormalizeInput): CategoryNormalized {
  const input: NormalizeInput = { ...given, title: given.title.slice(0, MAX_TITLE_LENGTH) }
  const attributes = attributesOf(input)
  const scopeReason = decideScope(input.title, attributes.is_multi_size)
  const modelNorm = normalizeModelNumber(input.modelRaw ?? '')
  return {
    attributes,
    brandNorm: attributes.brand.value,
    modelNorm: modelNorm === '' ? null : modelNorm,
    packCount: attributes.pack_count.value,
    inScope: scopeReason === null,
    scopeReason,
    attributesComplete:
      isKnownCapacity(attributes.size.value) && attributes.chemistry.value !== UNKNOWN && attributes.rechargeable.value !== UNKNOWN && attributes.pack_count.value !== null,
  }
}
