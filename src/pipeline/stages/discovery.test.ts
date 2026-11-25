import { describe, expect, it } from 'vitest'
import type { ListingPage } from '@/extract/homedepot/search'
import { expectedPageCount, hasUnnamedProducts, isDiscoveryComplete, itemNumbersOf, type PageRead, searchKeyOf, typicalTotal } from './discovery'

const LIMITS = { pageSize: 24, maxPagesPerQuery: 25 }
const url = (offset: number, query = 'batteries') => `serpapi:home_depot?nao=${offset}&ps=24&q=${query}&store_id=6891`

const page = (offset: number, options: Partial<ListingPage> & { count?: number; query?: string } = {}): PageRead => {
  const { count = 24, query, ...rest } = options
  const items = Array.from({ length: count }, (_, index) => ({ externalId: String(offset + index) })) as unknown as ListingPage['items']
  return {
    url: url(offset, query),
    page: { store: { id: '6891', name: 'Bronx Terminal' }, totalResults: 60, nextOffset: offset + 24, items, rejected: 0, rejectedIds: [], isNoResults: false, ...rest },
  }
}

describe('search bookkeeping', () => {
  it('names a search by its first page, whatever page a request is for', () => {
    expect(searchKeyOf(url(48))).toBe(url(0))
    expect(searchKeyOf(url(48, 'AA'))).not.toBe(searchKeyOf(url(48)))
  })

  it('expects enough pages for the reported total, at least one, and never more than the cap', () => {
    expect(expectedPageCount(458, LIMITS)).toBe(20)
    expect(expectedPageCount(24, LIMITS)).toBe(1)
    expect(expectedPageCount(25, LIMITS)).toBe(2)
    expect(expectedPageCount(0, LIMITS)).toBe(1)
    expect(expectedPageCount(10_000, LIMITS)).toBe(25)
  })
})

describe('what the pages say', () => {
  it('takes the middle of the totals reported, so one wild figure changes nothing', () => {
    expect(typicalTotal([])).toBeNull()
    expect(typicalTotal([458])).toBe(458)
    expect(typicalTotal([458, 5000, 457, 458])).toBe(458)
    expect(typicalTotal([458, 5, 458])).toBe(458)
    // Two figures that disagree: the higher one, so the search is not cut short.
    expect(typicalTotal([60, 5])).toBe(60)
  })

  it('lists rejected products by item number too, and notices one that cannot be named', () => {
    const named = page(0, { count: 2, rejected: 1, rejectedIds: ['777'] })
    expect(itemNumbersOf([named])).toEqual(['0', '1', '777'])
    expect(hasUnnamedProducts([named])).toBe(false)
    expect(hasUnnamedProducts([page(0, { count: 2, rejected: 2, rejectedIds: ['777'] })])).toBe(true)
  })

  it('is not misled about the end of a search by one inflated total', () => {
    const pages = [page(0), page(24, { totalResults: 5000 }), page(48, { count: 12 })]
    expect(isDiscoveryComplete(pages, 24)).toBe(true)
  })
})

describe('isDiscoveryComplete', () => {
  it('is complete when the last page has no next page, is empty, or reaches the reported total', () => {
    expect(isDiscoveryComplete([page(0), page(24), page(48, { count: 12, nextOffset: null })], 24)).toBe(true)
    expect(isDiscoveryComplete([page(0), page(24), page(48, { count: 0 })], 24)).toBe(true)
    expect(isDiscoveryComplete([page(0), page(24), page(48, { count: 12 })], 24)).toBe(true)
    expect(isDiscoveryComplete([page(0, { totalResults: 5, count: 5, nextOffset: null })], 24)).toBe(true)
  })

  it('is not complete when the search was cut short, a page is missing, or nothing was read', () => {
    expect(isDiscoveryComplete([page(0), page(24)], 24)).toBe(false)
    expect(isDiscoveryComplete([page(0), page(48, { nextOffset: null })], 24)).toBe(false)
    expect(isDiscoveryComplete([page(24), page(48, { nextOffset: null })], 24)).toBe(false)
    expect(isDiscoveryComplete([], 24)).toBe(false)
  })

  it('follows the offsets the pages themselves give, when they are not multiples of the page size', () => {
    const chain = [page(0), page(24, { count: 23, nextOffset: 47 }), page(47, { count: 0 })]
    expect(isDiscoveryComplete(chain, 24)).toBe(true)
    expect(isDiscoveryComplete([page(0), page(47, { count: 0 })], 24)).toBe(false)
  })

  it('does not take an empty page in the middle of a search for its end', () => {
    const glitch = [page(0, { totalResults: 458 }), page(24, { totalResults: 458, count: 0, nextOffset: null })]
    expect(isDiscoveryComplete(glitch, 24)).toBe(false)
    const noResults = { totalResults: null, count: 0, nextOffset: null, isNoResults: true }
    expect(isDiscoveryComplete([page(0, { totalResults: 458 }), page(24, noResults)], 24)).toBe(false)
    expect(isDiscoveryComplete([page(0, { totalResults: 50 }), page(24, { totalResults: 50 }), page(48, noResults)], 24)).toBe(true)
  })

  it('does not take a page of unreadable products for the end of the search', () => {
    expect(isDiscoveryComplete([page(0, { totalResults: 600 }), page(24, { totalResults: 600, count: 0, rejected: 24 })], 24)).toBe(false)
  })

  it('needs every search to be complete, each judged by its own total', () => {
    const short = page(0, { query: 'AA', totalResults: 5, count: 5, nextOffset: null })
    expect(isDiscoveryComplete([page(0), page(24), page(48, { nextOffset: null }), short], 24)).toBe(true)
    expect(isDiscoveryComplete([page(0), page(24), short], 24)).toBe(false)
  })

  it('treats a page that reports no total as open-ended', () => {
    expect(isDiscoveryComplete([page(0, { totalResults: null })], 24)).toBe(false)
    expect(isDiscoveryComplete([page(0, { totalResults: null, nextOffset: null })], 24)).toBe(true)
  })
})
