/** Small list helpers the readers share. */

/** Each value once, in the order first seen. */
export const distinct = <T>(values: readonly T[]): readonly T[] => [...new Set(values)]

/** The one value of a list, or null when it has none or several: several readings that differ settle nothing. */
export function onlyValue<T>(values: readonly T[]): T | null {
  const [only, ...rest] = values
  return only !== undefined && rest.length === 0 ? only : null
}
