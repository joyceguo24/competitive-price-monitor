import type { Attribute, NormalizeInput } from '@/core/normalize/types'
import { normalizeModelNumber } from '@/core/text/text'
import { UNKNOWN, type CategoryNormalized } from '../types'
import { resolveToolBrand, resolveToolLine, type BrandFound, type LineFound } from './brands'
import { ampHourClassOf, findAmpHours, findPackRatings } from './capacity'
import { brushlessFromWords, detailsOf } from './details'
import { batteriesFromWords, kitFromWords, portsFromWords } from './kit'
import { decodeModel, type ModelDecoded } from './model-decode'
import { packCountsFromWords } from './pack-count'
import { candidate, resolve } from './resolve'
import { decideScope, namesPlatform, namesPower } from './scope'
import { readToolSpecTable, type ToolSpecFacts } from './spec-table'
import { readKind, type KindRead } from './tool-kind'
import { BOX_CONTENTS, isBatteryKind, isToolKind, OTHER, VOLTAGE_CLASSES, type ToolKind } from './vocabulary'
import { voltageFromWords, voltageOfLine } from './voltage'
import { wordsOf } from './words'

/**
 * Turns a power tool's title, model number and specification table into the
 * shared attribute record (schema 2). Pure and deterministic: no network, no
 * clock. The model number itself is kept only as `normalizeModelNumber`
 * gives it: it is what pairs one tool across the two stores.
 */

/** Only this much of a title is read, as for batteries: the cap bounds the time a malformed one takes. */
export const MAX_TITLE_LENGTH = 1_000

type Clues = Readonly<{ input: NormalizeInput; words: string; spec: ToolSpecFacts; brand: BrandFound; decoded: ModelDecoded; titleKind: KindRead }>

function gatherClues(input: NormalizeInput): Clues {
  const words = wordsOf(input.title)
  const brand = resolveToolBrand(input.brandRaw, input.title)
  const decoded = decodeModel(brand.is_known ? brand.value : null, input.modelRaw)
  return { input, words, spec: readToolSpecTable(input.specifications), brand, decoded, titleKind: readKind(words) }
}

/** A number that allows several kinds (Milwaukee's `48-59-`: a charger or a starter kit) disagrees only with a kind outside them. */
function sizeOf({ spec, titleKind, decoded }: Clues): Attribute<string> {
  const onlyDecoded = decoded.kinds.length === 1 ? (decoded.kinds[0] ?? null) : null
  const stated = resolve<string>([candidate(spec.kind, 'spec_table'), candidate(titleKind.kind, 'title'), candidate(onlyDecoded, 'model_decode')], UNKNOWN)
  const [firstAllowed] = decoded.kinds
  const isOutside = decoded.kinds.length > 1 && stated.source !== 'none' && !(decoded.kinds as readonly string[]).includes(stated.value)
  return isOutside && stated.conflict === null && firstAllowed !== undefined ? { ...stated, conflict: { value: firstAllowed, source: 'model_decode' } } : stated
}

/** The line was read from the title itself, so it only fills a gap ("FLEXVOLT 9.0 Ah Battery"): it is no second opinion. */
function chemistryOf({ spec, words, decoded }: Clues, kind: string, line: LineFound | null): Attribute<string> {
  const stated = resolve<string>([candidate(spec.voltage, 'spec_table'), candidate(voltageFromWords(words, kind), 'title'), candidate(decoded.voltage, 'model_decode')], UNKNOWN)
  const fromLine = voltageOfLine(line?.key ?? null, kind)
  return stated.source === 'none' && fromLine !== null ? { value: fromLine, source: 'product_line', conflict: null } : stated
}

/** The third key: a pack's capacity, a charger's ports, or what comes in a tool's box. A corded tool has no battery to come with it. */
function boxOf({ spec, words, decoded }: Clues, kind: string, chemistry: string): Attribute<string> {
  if (isBatteryKind(kind)) {
    const fromSpec = spec.ampHours === null ? null : ampHourClassOf([spec.ampHours])
    return resolve<string>([candidate(fromSpec, 'spec_table'), candidate(ampHourClassOf(findPackRatings(words)), 'title')], UNKNOWN)
  }
  if (kind === 'charger') return { value: portsFromWords(words), source: 'title', conflict: null }
  if (chemistry === 'corded') return { value: 'tool_only', source: 'chemistry', conflict: null }
  return resolve<string>([candidate(spec.contents, 'spec_table'), candidate(kitFromWords(words), 'title'), candidate(decoded.contents, 'model_decode')], UNKNOWN)
}

const isKnownKind = (kind: string): boolean => isToolKind(kind) || kind === OTHER

function packCountOf({ spec, words, input, decoded }: Clues, kind: string): Attribute<number | null> {
  const isBattery = kind === 'battery'
  // A starter kit's "2 Pk" counts the packs in the kit, not kits.
  const inTitle = kind === 'battery_starter_kit' ? [] : packCountsFromWords(words, isBattery)
  const fromSpec = spec.packCount ?? (isBattery && spec.batteriesIncluded !== null && spec.batteriesIncluded > 0 ? spec.batteriesIncluded : null)
  const stated = resolve<number | null>(
    [
      candidate(fromSpec, 'spec_table'),
      candidate(input.packQuantity, 'structured_data'),
      candidate(inTitle.length === 1 ? (inTitle[0] ?? null) : null, 'title'),
      candidate(isBattery ? decoded.packCount : null, 'model_decode'),
    ],
    null,
  )
  if (inTitle.length > 1) {
    // The title gives several counts. If none is the stated one, the title disagrees; its largest is recorded.
    const largest = inTitle.at(-1)
    const isDisagreeing = stated.value !== null && stated.conflict === null && largest !== undefined && !inTitle.includes(stated.value)
    return isDisagreeing ? { ...stated, conflict: { value: largest, source: 'title' } } : stated
  }
  if (stated.value !== null) return stated
  // Nothing counts. A tool, kit or charger is sold one at a time, as its kind says; a pack nobody counted is assumed
  // single, so a match resting on it is reviewed, as for batteries.
  return { value: 1, source: isBattery || !isKnownKind(kind) ? 'assumed_single' : 'size_code', conflict: null }
}

function batteriesOf({ spec, words, decoded }: Clues, kind: string, chemistry: string): number | null {
  if (kind === 'battery' || kind === 'charger' || chemistry === 'corded') return null
  const inTitle = kind === 'battery_starter_kit' ? packCountsFromWords(words, true) : []
  const counted = inTitle.length === 1 ? (inTitle[0] ?? null) : null
  return spec.batteriesIncluded ?? counted ?? batteriesFromWords(words) ?? decoded.batteries
}

const BATTERY_PLATFORMS: ReadonlySet<string> = new Set(['12v', '18_20v', '40_60v', 'multi_voltage'])
const knownKindOrNull = (value: string): ToolKind | typeof OTHER | null => (isToolKind(value) ? value : value === OTHER ? OTHER : null)

function scopeOf(clues: Clues, kind: string, chemistry: string) {
  const isDecodedTool = clues.decoded.contents !== null
  return decideScope({
    words: clues.words,
    kind: { ...clues.titleKind, kind: knownKindOrNull(kind) },
    isPowered: namesPower(clues.words) || chemistry !== UNKNOWN || isDecodedTool,
    isOnPlatform: namesPlatform(clues.words) || BATTERY_PLATFORMS.has(chemistry) || isDecodedTool,
  })
}

export function normalizePowerTool(given: NormalizeInput): CategoryNormalized {
  const input: NormalizeInput = { ...given, title: given.title.slice(0, MAX_TITLE_LENGTH) }
  const clues = gatherClues(input)
  const size = sizeOf(clues)
  const line = resolveToolLine(clues.brand.is_known ? clues.brand.value : null, clues.words, size.value)
  const chemistry = chemistryOf(clues, size.value, line)
  const rechargeable = boxOf(clues, size.value, chemistry.value)
  const packCount = packCountOf(clues, size.value)
  const scopeReason = scopeOf(clues, size.value, chemistry.value)
  const modelNorm = normalizeModelNumber(input.modelRaw ?? '')
  const details = detailsOf({
    kind: size.value,
    title: input.title,
    ampHours: clues.spec.ampHours === null ? (isBatteryKind(size.value) ? findPackRatings : findAmpHours)(clues.words) : [clues.spec.ampHours],
    brushless: clues.spec.brushless ?? brushlessFromWords(clues.words),
    specSize: clues.spec.chuckOrDriveSize,
    batteries: batteriesOf(clues, size.value, chemistry.value),
    toolCount: size.value === 'combo_kit' ? clues.titleKind.toolCount : null,
  })
  return {
    attributes: {
      schema_version: 2,
      profile: 'power_tools',
      size,
      chemistry,
      rechargeable,
      pack_count: packCount,
      brand: clues.brand,
      product_line: { value: line?.key ?? null, source: line === null ? 'none' : 'title' },
      performance_tier: line?.tier ?? 'unknown',
      capacity_mah: { value: null, source: 'none' },
      is_multi_size: size.value === 'combo_kit',
      attribute_conflict: [size, chemistry, rechargeable, packCount].some((attribute) => attribute.conflict !== null),
      details,
    },
    brandNorm: clues.brand.value,
    modelNorm: modelNorm === '' ? null : modelNorm,
    packCount: packCount.value,
    inScope: scopeReason === null,
    scopeReason,
    attributesComplete:
      isToolKind(size.value) &&
      (VOLTAGE_CLASSES as readonly string[]).includes(chemistry.value) &&
      (BOX_CONTENTS as readonly string[]).includes(rechargeable.value) &&
      packCount.value !== null,
  }
}
