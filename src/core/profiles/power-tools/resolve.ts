import type { Attribute, AttributeSource } from '@/core/normalize/types'

/**
 * Precedence, as for batteries: sources are asked in order (specification
 * table, structured data, title, then the inferences that only fill a gap).
 * The first with a value wins; the first later one that says something else
 * is kept as the conflict, never used.
 */

export type Candidate<T> = Readonly<{ value: T; source: AttributeSource }>

export const candidate = <T>(value: T | null, source: AttributeSource): Candidate<T> | null => (value === null ? null : { value, source })

export function resolve<T>(candidates: readonly (Candidate<T> | null)[], unknown: T): Attribute<T> {
  const stated = candidates.filter((entry): entry is Candidate<T> => entry !== null)
  const [kept] = stated
  if (kept === undefined) return { value: unknown, source: 'none', conflict: null }
  return { value: kept.value, source: kept.source, conflict: stated.find((entry) => entry.value !== kept.value) ?? null }
}
