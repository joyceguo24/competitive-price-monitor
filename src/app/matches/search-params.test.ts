import { describe, expect, it } from 'vitest'
import { matchesHref, parseMatchFilters } from './search-params'

describe('matches address', () => {
  it('opens on the review queue, and reads a tab, a pair and a product', () => {
    expect(parseMatchFilters({})).toEqual({ view: 'queue' })
    expect(parseMatchFilters({ view: 'audit' })).toEqual({ view: 'audit' })
    expect(parseMatchFilters({ view: 'all', match: '12', product: '7' })).toEqual({ view: 'all', matchId: 12, productId: 7 })
    expect(parseMatchFilters({ view: ['all', 'queue'], match: ['3', '4'] })).toEqual({ view: 'all', matchId: 3 })
  })

  it.each([
    [{ view: 'everything' }, { view: 'queue' }],
    [{ view: 'all', match: '1 or 1=1' }, { view: 'all' }],
    [{ match: '-4', product: '0' }, { view: 'queue' }],
    [{ product: '1.5' }, { view: 'queue' }],
    [{ match: '99999999999999999999' }, { view: 'queue' }],
    [{ view: '<script>' }, { view: 'queue' }],
  ])('ignores a value that is not valid (%#)', (raw, expected) => {
    expect(parseMatchFilters(raw)).toEqual(expected)
  })

  it('reads a category and writes it first, leaving it out when it is the default', () => {
    expect(parseMatchFilters({ category: 'light-bulbs', view: 'audit' })).toEqual({ view: 'audit', category: 'light-bulbs' })
    expect(parseMatchFilters({ category: 'light bulbs' })).toEqual({ view: 'queue' })
    expect(matchesHref({ view: 'queue', category: 'light-bulbs' })).toBe('/matches?category=light-bulbs')
    expect(matchesHref({ view: 'all', matchId: 4, category: 'trash-bags' })).toBe('/matches?category=trash-bags&view=all&match=4')
    expect(matchesHref({ view: 'all', matchId: 4, category: undefined })).toBe('/matches?view=all&match=4')
    const filters = { view: 'all', productId: 9, category: 'power-tools' } as const
    expect(parseMatchFilters(Object.fromEntries(new URLSearchParams(matchesHref(filters).split('?')[1])))).toEqual(filters)
  })

  it('writes an address that reads back as the same view', () => {
    expect(matchesHref({ view: 'queue' })).toBe('/matches')
    expect(matchesHref({ view: 'audit' })).toBe('/matches?view=audit')
    expect(matchesHref({ view: 'all', matchId: 12 })).toBe('/matches?view=all&match=12')
    expect(matchesHref({ view: 'queue', productId: 7 })).toBe('/matches?product=7')
    const filters = { view: 'all', matchId: 5, productId: 9 } as const
    expect(parseMatchFilters(Object.fromEntries(new URLSearchParams(matchesHref(filters).split('?')[1])))).toEqual(filters)
  })
})
