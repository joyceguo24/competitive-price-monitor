import { canonicalizeText } from '@/core/text/text'
import type { KitContent, ToolKind, VoltageClass } from './vocabulary'

/**
 * What a DeWalt or Milwaukee model number says by itself. Both makers code
 * what comes in the box into the number: Milwaukee's `-20` is the bare tool
 * and `-21`/`-22` a kit with one or two batteries; DeWalt's trailing `B` is
 * the bare tool and `D2`, `P1` or `D1M1` name the batteries of a kit. Battery
 * packs and chargers have families of their own (`48-11-`, `48-59-`, `DCB`).
 *
 * This is the lowest-precedence source: it fills a gap the title left and is
 * recorded as a conflict when it disagrees, never used over a stated value.
 * Only the number as the retailer gave it is read; the number itself is
 * never changed, since it is what pairs one tool across two stores.
 */

export type ModelDecoded = Readonly<{
  /** The kinds the number allows; a Milwaukee `48-59-` is a charger or a starter kit. Empty when it says nothing. */
  kinds: readonly ToolKind[]
  contents: KitContent | null
  /** Batteries in a kit. */
  batteries: number | null
  /** Battery packs in a battery listing (DeWalt sells two as `-2`). */
  packCount: number | null
  voltage: VoltageClass | null
}>

const NOTHING: ModelDecoded = { kinds: [], contents: null, batteries: null, packCount: null, voltage: null }

const bare: ModelDecoded = { ...NOTHING, contents: 'tool_only', batteries: 0 }
const kitWith = (batteries: number | null): ModelDecoded => ({ ...NOTHING, contents: 'kit', batteries })

/** M12 and M18 tools are numbered 2000 to 3999; the suffix's second digit is 0 bare, 1 or 2 batteries, more in a combo kit (its tools). */
const MILWAUKEE_TOOL = /^[23]\d{3}-2(\d)[A-Z]*$/
const MILWAUKEE_CORDED = /^[56]\d{3}-\d{1,2}[A-Z]*$/
const MILWAUKEE_BATTERY = /^48-11-(\d{2})\d{2}[A-Z]*$/
const MILWAUKEE_CHARGER_OR_STARTER = /^48-59-\d{4}[A-Z]*$/
const MILWAUKEE_BATTERY_VOLTAGE: Readonly<Record<string, VoltageClass>> = { '18': '18_20v', '24': '12v' }

function decodeMilwaukee(model: string): ModelDecoded {
  const battery = MILWAUKEE_BATTERY.exec(model)
  if (battery !== null) return { ...NOTHING, kinds: ['battery'], voltage: MILWAUKEE_BATTERY_VOLTAGE[battery[1] ?? ''] ?? null }
  if (MILWAUKEE_CHARGER_OR_STARTER.test(model)) return { ...NOTHING, kinds: ['charger', 'battery_starter_kit'] }
  if (MILWAUKEE_CORDED.test(model)) return { ...NOTHING, voltage: 'corded' }
  const digit = MILWAUKEE_TOOL.exec(model)?.[1]
  if (digit === undefined) return NOTHING
  const count = Number(digit)
  return count === 0 ? bare : kitWith(count <= 2 ? count : null)
}

/** `DCB` and `DCBP` numbers: 20V MAX packs (2xx), FLEXVOLT packs (6xx), 12V MAX packs (12x), POWERSTACK packs and chargers (10x, 11x, 11xx). */
const DEWALT_PLATFORM = /^DCB(P?)(\d{3,4})(?:-(\d))?([A-Z0-9]*)$/
const DEWALT_TOOL = /^DC([A-Z]{1,2})\d{2,4}([A-Z0-9]*)$/
/** One letter and a count per battery type: `D2`, `P1`, `D1M1`, with a variant letter after (`E2T`). */
const KIT_SUFFIX = /(?:[A-Z]\d){1,3}[A-Z]{0,2}$/
const BARE_SUFFIX = /B$/
const DEWALT_CORDED = /^(?:DW[EDPS]\d{3,4}|DW\d{3}(?!\d)|D2\d{4})/

type PlatformFamily = Readonly<{ kind: 'battery' | 'charger'; voltage: VoltageClass | null }>

function familyOf(isPowerstack: boolean, digits: string): PlatformFamily | null {
  if (isPowerstack || /^2\d\d$/.test(digits)) return { kind: 'battery', voltage: '18_20v' }
  if (/^6\d\d$/.test(digits)) return { kind: 'battery', voltage: 'multi_voltage' }
  if (/^12\d$/.test(digits)) return { kind: 'battery', voltage: '12v' }
  return /^1[01]\d$|^11\d\d$/.test(digits) ? { kind: 'charger', voltage: null } : null
}

function decodeDewaltPlatform(match: RegExpExecArray): ModelDecoded {
  const [, powerstack = '', digits = '', count, suffix = ''] = match
  const family = familyOf(powerstack === 'P', digits)
  if (family === null) return NOTHING
  if (family.kind === 'charger') return { ...NOTHING, kinds: ['charger'] }
  const packs = count === undefined ? null : Number(count)
  if (suffix.includes('C')) return { ...NOTHING, kinds: ['battery_starter_kit'], voltage: family.voltage, batteries: packs }
  const packCount = suffix === '' ? (packs ?? 1) : packs
  return { ...NOTHING, kinds: ['battery'], voltage: family.voltage, packCount }
}

function decodeDewaltTool(prefix: string, suffix: string): ModelDecoded {
  const kinds: readonly ToolKind[] = prefix === 'K' ? ['combo_kit'] : []
  const kit = KIT_SUFFIX.exec(suffix)?.[0]
  if (kit !== undefined) {
    const batteries = [...kit].filter((character) => /\d/.test(character)).reduce((total, digit) => total + Number(digit), 0)
    return { ...kitWith(batteries), kinds }
  }
  return BARE_SUFFIX.test(suffix) ? { ...bare, kinds } : { ...NOTHING, kinds }
}

function decodeDewalt(model: string): ModelDecoded {
  const platform = DEWALT_PLATFORM.exec(model)
  if (platform !== null) return decodeDewaltPlatform(platform)
  if (DEWALT_CORDED.test(model)) return { ...NOTHING, voltage: 'corded' }
  const tool = DEWALT_TOOL.exec(model)
  const [, prefix = '', suffix = ''] = tool ?? []
  // A DCB number outside the known families (DCB132, DCB2108) says nothing.
  return tool === null || prefix.startsWith('B') ? NOTHING : decodeDewaltTool(prefix, suffix)
}

const DECODERS: ReadonlyMap<string, (model: string) => ModelDecoded> = new Map([
  ['milwaukee', decodeMilwaukee],
  ['dewalt', decodeDewalt],
])

export function decodeModel(brandKey: string | null, modelRaw: string | null): ModelDecoded {
  const decoder = brandKey === null ? undefined : DECODERS.get(brandKey)
  if (decoder === undefined || modelRaw === null) return NOTHING
  return decoder(canonicalizeText(modelRaw).toUpperCase().replace(/\s+/g, ''))
}
