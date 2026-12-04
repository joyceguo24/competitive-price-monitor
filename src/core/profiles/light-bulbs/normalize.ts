import type { Attribute, AttributeSource, NormalizeInput } from '@/core/normalize/types'
import { UNKNOWN, type CategoryAttributes, type CategoryNormalized } from '@/core/profiles/types'
import { normalizeModelNumber } from '@/core/text/text'
import { resolveBrand, resolveLine, type BrandFound, type LineFound } from './brands'
import { brightnessOfLumens, findLumens, findTechnology, readWattage, type Technology, type WattageFound } from './brightness'
import { findColour, findKelvin } from './colour'
import { buildDetails } from './details'
import { findPackCount, namesSeveralBulbs } from './pack-count'
import { decideScope, namesAssortment } from './scope'
import { findShape, type ShapeFound } from './shape'
import { readSpecTable, type SpecFacts } from './spec-table'
import { MULTIPLE, groupOfSize, isBrightnessValue, isColourValue, isKnownSize } from './vocabulary'

/**
 * Turns a light bulb's title and specification table into the shared attribute
 * record (schema 2). Pure and deterministic: no network, no clock.
 *
 * Sources are asked in precedence order: specification table, structured data,
 * title, then the inferences that only fill a gap. The first source with a
 * value wins, and a later one that says something different is recorded as a
 * conflict, never used. Light bulbs have three inferences, each marked by its
 * source: a shape's usual base (`size_code`, as a battery's size code fixes its
 * chemistry), the colour a product line fixes (`product_line`), and the watt
 * class of a lumen output. The shared sources have no name for the last, so it
 * is marked `size_code` too: an inference from a code the listing states.
 */

/** Only this much of a title is read: real titles are under 200 characters. */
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

/** Sizes a more specific one refines without contradicting it: a PAR30 whose neck another source gives. */
const REFINED_BY: Readonly<Record<string, readonly string[]>> = { par30_e26: ['par30l_e26', 'par30s_e26'] }

function dropRefined(candidates: readonly (Candidate<string> | null)[]): readonly (Candidate<string> | null)[] {
  const values = candidates.map((entry) => entry?.value)
  return candidates.map((entry) => (entry !== null && (REFINED_BY[entry.value] ?? []).some((finer) => values.includes(finer)) ? null : entry))
}

type Clues = Readonly<{
  input: NormalizeInput
  spec: SpecFacts
  brand: BrandFound
  line: LineFound | null
  technology: Technology | null
  shape: ShapeFound
  colour: string | null
  isAssortment: boolean
}>

function gatherClues(input: NormalizeInput): Clues {
  const spec = readSpecTable(input.specifications)
  const brand = resolveBrand(input.brandRaw, input.title)
  const technology = spec.technology ?? findTechnology(input.title)
  return {
    input,
    spec,
    brand,
    line: resolveLine(brand.is_known ? brand.value : null, input.title),
    technology,
    shape: findShape(input.title),
    colour: findColour(input.title, technology),
    isAssortment: namesAssortment(input.title),
  }
}

function sizeOf({ spec, shape, isAssortment }: Clues): Attribute<string> {
  // Two shapes in a title that does not call itself an assortment settle nothing: the second may be a fitting it replaces.
  const title = shape.value === MULTIPLE && !isAssortment ? null : shape
  const stated = (found: ShapeFound | null, source: AttributeSource) => candidate(found !== null && !found.baseInferred ? found.value : null, source)
  const inferred = (found: ShapeFound | null) => candidate(found !== null && found.baseInferred ? found.value : null, 'size_code')
  return resolve(dropRefined([stated(spec.size, 'spec_table'), stated(title, 'title'), inferred(spec.size), inferred(title)]), UNKNOWN)
}

/** A bare LED wattage is read as an equivalent only beside a shape or a colour, which say the product is a household bulb. */
const hasContext = ({ spec, shape, colour }: Clues): boolean => spec.size !== null || shape.value !== null || shape.code !== null || colour !== null

function brightnessOf(clues: Clues, size: string, wattage: WattageFound): Attribute<string> {
  const stated = resolve([candidate(clues.spec.brightness, 'spec_table'), candidate(wattage.brightness, 'title')], UNKNOWN)
  if (stated.value !== UNKNOWN) return stated
  // Lumens only fill a gap, and only for a bulb that lights all round, which the lumen ranges are for.
  const lumens = clues.spec.lumens ?? findLumens(clues.input.title)
  const fromLumens = lumens !== null && groupOfSize(size) === 'standard' ? brightnessOfLumens(lumens) : null
  return fromLumens === null ? stated : { value: fromLumens, source: 'size_code', conflict: null }
}

const colourOf = ({ spec, colour, line }: Clues): Attribute<string> =>
  resolve([candidate(spec.colour, 'spec_table'), candidate(colour, 'title'), candidate(line?.colour ?? null, 'product_line')], UNKNOWN)

const positiveCount = (value: number | null): number | null => (value !== null && Number.isInteger(value) && value > 0 ? value : null)

function packCountOf({ input, spec }: Clues): Attribute<number | null> {
  const inTitle = findPackCount(input.title)
  const stated = resolve<number | null>(
    [candidate(spec.packCount, 'spec_table'), candidate(positiveCount(input.packQuantity), 'structured_data'), candidate(inTitle.kind === 'count' ? inTitle.value : null, 'title')],
    null,
  )
  if (inTitle.kind === 'count') return stated
  if (inTitle.kind === 'none') {
    // No source gives a count: one bulb, marked so a match relying on it is reviewed. A title that speaks of bulbs is not one bulb.
    const isUnstated = stated.value === null && !namesSeveralBulbs(input.title)
    return isUnstated ? { value: 1, source: 'assumed_single', conflict: null } : stated
  }
  // The title gives several counts. If none of them is the stated one, the title disagrees; its largest count is recorded.
  const largest = inTitle.values.at(-1)
  const isDisagreeing = stated.value !== null && stated.conflict === null && largest !== undefined && !inTitle.values.includes(stated.value)
  return isDisagreeing ? { ...stated, conflict: { value: largest, source: 'title' } } : stated
}

function attributesOf(clues: Clues): CategoryAttributes {
  const { input, spec, shape, technology, line } = clues
  const size = sizeOf(clues)
  const wattage = readWattage(input.title, technology, hasContext(clues))
  const chemistry = brightnessOf(clues, size.value, wattage)
  const rechargeable = colourOf(clues)
  const packCount = packCountOf(clues)
  return {
    schema_version: 2,
    profile: 'light_bulbs',
    size,
    chemistry,
    rechargeable,
    pack_count: packCount,
    brand: clues.brand,
    product_line: { value: line?.key ?? null, source: line === null ? 'none' : 'title' },
    performance_tier: line?.tier ?? 'unknown',
    capacity_mah: { value: null, source: 'none' },
    is_multi_size: size.value === MULTIPLE || clues.isAssortment,
    attribute_conflict: [size.conflict, chemistry.conflict, rechargeable.conflict, packCount.conflict].some((conflict) => conflict !== null),
    details: buildDetails({
      title: input.title,
      lumens: spec.lumens ?? findLumens(input.title),
      actualWatts: spec.actualWatts ?? wattage.actualWatts,
      dimmable: spec.dimmable,
      technology,
      lifeHours: spec.lifeHours,
      kelvin: spec.kelvin ?? findKelvin(input.title),
      shapeCode: spec.shapeCode ?? shape.code,
    }),
  }
}

const isComplete = (attributes: CategoryAttributes): boolean =>
  isKnownSize(attributes.size.value) && isBrightnessValue(attributes.chemistry.value) && isColourValue(attributes.rechargeable.value) && attributes.pack_count.value !== null

export function normalizeLightBulb(given: NormalizeInput): CategoryNormalized {
  const input: NormalizeInput = { ...given, title: given.title.slice(0, MAX_TITLE_LENGTH) }
  const attributes = attributesOf(gatherClues(input))
  const scopeReason = decideScope({ title: input.title, size: attributes.size.value, isMultiSize: attributes.is_multi_size })
  const modelNorm = normalizeModelNumber(input.modelRaw ?? '')
  return {
    attributes,
    brandNorm: attributes.brand.value,
    modelNorm: modelNorm === '' ? null : modelNorm,
    packCount: attributes.pack_count.value,
    inScope: scopeReason === null,
    scopeReason,
    attributesComplete: isComplete(attributes),
  }
}
