import { normalizeModelNumber } from '../text/text'
import { resolveBrand, resolveLine } from './brands'
import {
  chemistryOfSize,
  findCapacityMah,
  findChemistry,
  findRechargeable,
  isLithiumKind,
  isRechargeableChemistry,
  settleLithium,
  type ChemistryFound,
} from './chemistry'
import { decodeModel } from './model-decode'
import { findPackCount } from './pack-count'
import { decideScope, namesOnlyOtherVoltages } from './scope'
import { findSizes, type SizesFound } from './size'
import { readSpecTable, type SpecFacts } from './spec-table'
import {
  KNOWN_SIZES,
  type Attribute,
  type AttributeSource,
  type Chemistry,
  type NormalizedProduct,
  type NormalizeInput,
  type ProductAttributes,
  type Rechargeable,
  type Size,
} from './types'

/**
 * Turns a product's title and specification table into its typed attribute
 * record (design doc 6). Pure and deterministic: no network, no clock.
 *
 * Sources are asked in precedence order: specification table, structured
 * data, title, then the inferences that only fill a gap. The first source
 * with a value wins, and a later source that says something different is
 * recorded as a conflict, never used.
 */

/**
 * Only this much of a title is read. Real titles are under 200 characters; the
 * cap keeps the time spent on a malformed one bounded.
 */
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

const known = <T extends string>(value: T | 'unknown'): T | null => (value === 'unknown' ? null : value)

/** One size, an assortment, a size outside the vocabulary, or nothing said. */
function sizeSaid(found: SizesFound | null, hasOtherVoltage: boolean): Size | null {
  if (found === null) return null
  const [only] = found.sizes
  if (found.sizes.length > 1) return 'multiple'
  if (only !== undefined) return only
  return found.hasOther || hasOtherVoltage ? 'other' : null
}

const isKnownSize = (size: Size): boolean => (KNOWN_SIZES as readonly string[]).includes(size)

type Clues = Readonly<{
  input: NormalizeInput
  spec: SpecFacts
  brand: ReturnType<typeof resolveBrand>
  line: ReturnType<typeof resolveLine>
  model: ReturnType<typeof decodeModel>
}>

function gatherClues(input: NormalizeInput): Clues {
  const brand = resolveBrand(input.brandRaw, input.title)
  const brandKey = brand.is_known ? brand.value : null
  return { input, spec: readSpecTable(input.specifications), brand, line: resolveLine(brandKey, input.title), model: decodeModel(brandKey, input.modelRaw) }
}

const sizeOf = ({ input, spec, model }: Clues): Attribute<Size> =>
  resolve<Size>(
    [
      candidate(sizeSaid(spec.sizes, false), 'spec_table'),
      candidate(sizeSaid(findSizes(input.title), namesOnlyOtherVoltages(input.title)), 'title'),
      candidate<Size>(model?.size ?? null, 'model_decode'),
    ],
    'unknown',
  )

/** What a source says outright about recharging; the chemistry is asked only when none does. */
const rechargeableStated = ({ input, spec }: Clues): Attribute<Rechargeable> =>
  resolve<Rechargeable>([candidate(known(spec.rechargeable), 'spec_table'), candidate(known(findRechargeable(input.title)), 'title')], 'unknown')

function chemistryOf({ input, spec, model, line }: Clues, size: Size, stated: Rechargeable): Attribute<Chemistry> {
  const said: readonly Candidate<ChemistryFound>[] = [
    { value: spec.chemistry, source: 'spec_table' },
    { value: findChemistry(input.title), source: 'title' },
  ]
  const settledWith = (flag: Rechargeable): Attribute<Chemistry> =>
    resolve<Chemistry>(
      [
        ...said.map((entry) => candidate(known(settleLithium(entry.value, flag)), entry.source)),
        candidate(known(chemistryOfSize(size)), 'size_code'),
        candidate<Chemistry>(model?.chemistry ?? null, 'model_decode'),
        candidate<Chemistry>(line?.chemistry ?? null, 'product_line'),
      ],
      'unknown',
    )
  const first = settledWith(stated)
  const leftPlainLithium = stated === 'unknown' && said.some((entry) => entry.value === 'lithium')
  if (!leftPlainLithium || first.value === 'unknown' || isLithiumKind(first.value)) return first
  // One source says "lithium" and another names a different chemistry. The
  // disagreement must be recorded, so the plain "lithium" is read as the kind
  // of lithium cell that recharges, or does not, like the chemistry it is set against.
  return settledWith(isRechargeableChemistry(first.value))
}

function packCountOf({ input, spec }: Clues): Attribute<number | null> {
  const inTitle = findPackCount(input.title)
  const stated = resolve<number | null>(
    [
      candidate(spec.packCount, 'spec_table'),
      candidate(input.packQuantity, 'structured_data'),
      candidate(inTitle.kind === 'count' ? inTitle.value : null, 'title'),
    ],
    null,
  )
  if (inTitle.kind === 'count') return stated
  if (inTitle.kind === 'none') {
    // No source gives a count: a single cell, marked so a match relying on it is reviewed.
    return stated.value === null ? { value: 1, source: 'assumed_single', conflict: null } : stated
  }
  // The title gives several counts. If none of them is the stated one, the title disagrees; its largest count is recorded.
  const largest = inTitle.values.at(-1)
  const isDisagreeing = stated.value !== null && stated.conflict === null && largest !== undefined && !inTitle.values.includes(stated.value)
  return isDisagreeing ? { ...stated, conflict: { value: largest, source: 'title' } } : stated
}

function capacityOf({ input, spec }: Clues, rechargeable: Rechargeable): ProductAttributes['capacity_mah'] {
  if (rechargeable !== 'yes') return { value: null, source: 'none' }
  if (spec.capacityMah !== null) return { value: spec.capacityMah, source: 'spec_table' }
  const inTitle = findCapacityMah(input.title)
  return inTitle === null ? { value: null, source: 'none' } : { value: inTitle, source: 'title' }
}

function attributesOf(clues: Clues): ProductAttributes {
  const size = sizeOf(clues)
  const stated = rechargeableStated(clues)
  const chemistry = chemistryOf(clues, size.value, stated.value)
  const derived = isRechargeableChemistry(chemistry.value)
  const rechargeable: Attribute<Rechargeable> =
    stated.value === 'unknown' && derived !== 'unknown' ? { value: derived, source: 'chemistry', conflict: null } : stated
  const packCount = packCountOf(clues)
  return {
    size,
    chemistry,
    rechargeable,
    pack_count: packCount,
    brand: clues.brand,
    product_line: { value: clues.line?.key ?? null, source: clues.line === null ? 'none' : 'title' },
    performance_tier: clues.line?.tier ?? 'unknown',
    capacity_mah: capacityOf(clues, rechargeable.value),
    is_multi_size: size.value === 'multiple',
    attribute_conflict: size.conflict !== null || chemistry.conflict !== null || packCount.conflict !== null,
  }
}

export function normalizeProduct(given: NormalizeInput): NormalizedProduct {
  const input: NormalizeInput = { ...given, title: given.title.slice(0, MAX_TITLE_LENGTH) }
  const attributes = attributesOf(gatherClues(input))
  const scopeReason = decideScope({ title: input.title, size: attributes.size.value })
  const modelNorm = normalizeModelNumber(input.modelRaw ?? '')
  return {
    attributes,
    brandNorm: attributes.brand.value,
    modelNorm: modelNorm === '' ? null : modelNorm,
    packCount: attributes.pack_count.value,
    inScope: scopeReason === null,
    scopeReason,
    attributesComplete:
      isKnownSize(attributes.size.value) &&
      attributes.chemistry.value !== 'unknown' &&
      attributes.rechargeable.value !== 'unknown' &&
      attributes.pack_count.value !== null,
  }
}
