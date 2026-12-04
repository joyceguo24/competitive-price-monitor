import { canonicalizeText } from '@/core/text/text'
import type { Closure } from './vocabulary'

/**
 * Reads how a bag closes, from a title or a specification value. The first
 * rule that applies wins, built-in closures first: a flap-tie bag sold "with
 * ties" is still a flap-tie bag. Fleet Farm's names spell a drawstring several
 * ways ("Draw String", even "Draw Sring"); Glad's Quick-Tie and Iron Hold's
 * wing ties are flaps tied together.
 */

const CLOSURE_RULES: readonly (readonly [Closure, RegExp])[] = [
  ['drawstring', /\bdraw[- ]?(?:strings?|sring|tapes?|cords?)\b|\bcinch\b/],
  ['flap_tie', /\bflap[- ]?(?:ties?|tops?)\b|\bflaps\b|\b(?:quick|easy|wing)[- ]?ties?\b|\btie[- ]?flaps?\b/],
  ['handle_tie', /\bhandle[- ]?ties?\b|\btie[- ]?handles?\b/],
  ['twist_tie', /\btwist[- ]?ties?\b|\bties?\s+included\b|(?:\bwith|\bw\/|\bplus|\+|&)\s*(?:twist\s+)?ties\b/],
  // A specification table may say "None" or "Flat" on its own.
  ['none', /\bno[- ]closure\b|\bflat[- ]?top\b|\bopen[- ]?top\b|^(?:none|flat)$/],
]

/** The closure the text names, or null. */
export function findClosure(text: string): Closure | null {
  const canonical = canonicalizeText(text)
  return CLOSURE_RULES.find(([, pattern]) => pattern.test(canonical))?.[0] ?? null
}

/** The closure a bag type (the record's `chemistry` value) fixes when nothing names one: a paper lawn bag is folded shut, it has none. */
export const closureOfType = (type: string): Closure | null => (type === 'paper_lawn' ? 'none' : null)
