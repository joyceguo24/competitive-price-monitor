/**
 * Runs `work` on every item with at most `limit` in flight at once, and
 * returns the results in the order of the items. If any call throws, the
 * returned promise rejects and no further item is started; calls already in
 * flight run to their end.
 */
export async function mapWithLimit<T, R>(items: readonly T[], limit: number, work: (item: T, index: number) => Promise<R>): Promise<readonly R[]> {
  const results = new Map<number, R>()
  // The shared state: the index of the next item nobody has taken, and whether any call has failed.
  let next = 0
  let hasFailed = false
  const worker = async (): Promise<void> => {
    while (next < items.length && !hasFailed) {
      const index = next
      next += 1
      try {
        results.set(index, await work(items[index], index))
      } catch (error) {
        hasFailed = true
        throw error
      }
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return items.map((_, index) => results.get(index) as R)
}
