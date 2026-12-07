import { canonicalizeText } from '@/core/text/text'
import { formatAmpHours } from './capacity'
import type { DetailKey } from './vocabulary'

/**
 * The facts a product page shows that matching does not read: a pack's
 * amp-hours, a brushless motor, a drill's chuck or a saw's blade, the
 * batteries in a kit, the tools in a combo kit. Each is shown as found and
 * left out when no source gives it.
 */

export type DetailFacts = Readonly<{
  /** The resolved kind (the `size` key). */
  kind: string
  title: string
  ampHours: readonly number[]
  brushless: boolean | null
  /** The chuck or drive size from a specification table, as it reads. */
  specSize: string | null
  batteries: number | null
  toolCount: number | null
}>

/** Kinds sized by their chuck or drive. */
const DRIVE_KINDS: ReadonlySet<string> = new Set(['drill_driver', 'hammer_drill', 'right_angle_drill', 'screwdriver', 'rotary_hammer', 'impact_driver', 'impact_wrench', 'ratchet'])
/** Kinds sized by their blade, disc or pad. */
const BLADE_KINDS: ReadonlySet<string> = new Set(['circular_saw', 'miter_saw', 'table_saw', 'chop_saw', 'cut_off_tool', 'angle_grinder', 'sander', 'polisher'])

/** "1/2 in.", "7-1/4 in.", "12 in.", "1/2\"": the first size a title gives in inches. "3-in-1" is not one. */
const SIZE = /(?<![\d/.-])(\d{1,2}-\d\/\d{1,2}|\d\/\d{1,2}|\d{1,2})\s?(?:in\b\.?|inch(?:es)?\b|")(?!-)/

export function sizeInTitle(title: string): string | null {
  const size = SIZE.exec(canonicalizeText(title))?.[1]
  return size === undefined ? null : `${size} in.`
}

/** A title that names the motor: "Brushless", or (rarely said) "Brushed". */
export function brushlessFromWords(words: string): boolean | null {
  if (/\bbrushless\b/.test(words)) return true
  return /\bbrushed\b/.test(words) ? false : null
}

type Entry = readonly [DetailKey, string | null]

export function detailsOf(facts: DetailFacts): Readonly<Record<string, string>> {
  const size = facts.specSize ?? sizeInTitle(facts.title)
  const entries: readonly Entry[] = [
    ['amp_hours', facts.ampHours.length === 0 ? null : facts.ampHours.map(formatAmpHours).join(', ')],
    ['brushless', facts.brushless === null ? null : facts.brushless ? 'yes' : 'no'],
    ['chuck_or_drive_size', DRIVE_KINDS.has(facts.kind) ? size : null],
    ['blade_size', BLADE_KINDS.has(facts.kind) ? size : null],
    ['batteries_included', facts.batteries === null ? null : String(facts.batteries)],
    ['tool_count', facts.toolCount === null ? null : String(facts.toolCount)],
  ]
  return Object.fromEntries(entries.filter((entry): entry is readonly [DetailKey, string] => entry[1] !== null))
}
