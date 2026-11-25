import { offsetOf, withOffset } from '@/core/sources/serpapi-request'
import type { ListingPage } from '@/extract/homedepot/search'

/**
 * Bookkeeping for a paged search ("discovery"): which search a page belongs
 * to, how many pages the search should have, and whether the pages in hand
 * reach its end. Pure, so acquire and extract agree on what "complete" means.
 */

export type PagingLimits = Readonly<{ pageSize: number; maxPagesPerQuery: number }>

/** One search page that was read: the request it answered and what it said. */
export type PageRead = Readonly<{ url: string; page: ListingPage }>

/** A search without its page: the request for its first page. */
export const searchKeyOf = (url: string): string => withOffset(url, 0)

/** Pages a search needs, from the total it reported and the page cap. */
export function expectedPageCount(totalResults: number, limits: PagingLimits): number {
  return Math.max(1, Math.min(Math.ceil(totalResults / limits.pageSize), limits.maxPagesPerQuery))
}

const hasNothing = (page: ListingPage): boolean => page.items.length + page.rejected === 0

/**
 * The total a search has, from what its pages reported. Pages do not always
 * agree, and one wild figure must neither cut the search short nor make a
 * finished one look unfinished, so the middle value is used. With an even
 * number of figures the higher middle one is taken: asking for a page too
 * many costs one call, stopping a page too soon loses products.
 */
export function typicalTotal(reported: readonly number[]): number | null {
  if (reported.length === 0) return null
  const sorted = reported.toSorted((left, right) => left - right)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Every item number the pages show as on sale, readable or not. */
export const itemNumbersOf = (pages: readonly PageRead[]): readonly string[] =>
  pages.flatMap((read) => [...read.page.items.map((item) => item.externalId), ...read.page.rejectedIds])

/** True when a page held a product whose item number could not be read: nobody can say which product it was. */
export const hasUnnamedProducts = (pages: readonly PageRead[]): boolean =>
  pages.some((read) => read.page.rejected > read.page.rejectedIds.length)

function reachesItsEnd(pages: readonly PageRead[], pageSize: number): boolean {
  const ordered = pages.toSorted((left, right) => offsetOf(left.url) - offsetOf(right.url))
  // Each page must be the one its predecessor pointed at, or the next by plain arithmetic.
  const hasEveryPage = ordered.every((read, index) => {
    const offset = offsetOf(read.url)
    const before = ordered[index - 1]
    if (before === undefined) return offset === 0
    return offset === before.page.nextOffset || offset === offsetOf(before.url) + pageSize
  })
  const last = ordered.at(-1)
  if (!hasEveryPage || last === undefined) return false
  // With a reported total, the pages must reach it: an empty page in the middle
  // of a search is a glitch, not its end. Without one, only an empty page or a
  // missing "next" link marks the end.
  const total = typicalTotal(pages.flatMap((read) => (read.page.totalResults === null ? [] : [read.page.totalResults])))
  if (total !== null) return offsetOf(last.url) + pageSize >= total
  return hasNothing(last.page) || last.page.nextOffset === null
}

/**
 * True when every search was read from its first page to its last. A search
 * cut short by the page cap, or missing a page in the middle, is not complete,
 * and an incomplete search proves nothing about what is no longer sold.
 */
export function isDiscoveryComplete(pages: readonly PageRead[], pageSize: number): boolean {
  if (pages.length === 0) return false
  const bySearch = Map.groupBy(pages, (read) => searchKeyOf(read.url))
  return [...bySearch.values()].every((group) => reachesItsEnd(group, pageSize))
}
