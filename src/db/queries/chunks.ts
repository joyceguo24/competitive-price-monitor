/** SQLite bounds the values one statement may carry, so a long list of ids is asked for in pieces of this size. */
export const IDS_PER_QUERY = 500

/** A list cut into consecutive pieces of at most `size`. */
export const chunksOf = <T>(items: readonly T[], size: number): readonly (readonly T[])[] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, (index + 1) * size))
