import { describe, expect, it } from 'vitest'
import { BATTERY_GROUPS } from '@/core/compare/overview'
import { compareHref, groupKeyOf, parseCompareView } from './search-params'

describe('compare page address', () => {
  it('starts on every row, dearest first, on the first page of the newest compared run', () => {
    expect(parseCompareView({})).toEqual({ runId: undefined, view: 'all', sort: 'gap_desc', page: 1 })
  })

  it('reads the run, the view, the order and the page', () => {
    expect(parseCompareView({ run: '3', view: 'pricier', sort: 'title', page: '2' })).toEqual({ runId: 3, view: 'pricier', sort: 'title', page: 2 })
    expect(parseCompareView({ view: ['cheaper', 'parity'] })).toMatchObject({ view: 'cheaper' })
  })

  it('ignores a value that is not valid, never passing it on', () => {
    expect(parseCompareView({ run: 'abc', view: 'everything', sort: '1; drop table', page: '-4' })).toEqual({ runId: undefined, view: 'all', sort: 'gap_desc', page: 1 })
    expect(parseCompareView({ run: '0', page: '1.5' })).toEqual({ runId: undefined, view: 'all', sort: 'gap_desc', page: 1 })
    expect(parseCompareView({ page: '99999999999' }).page).toBe(1)
  })

  it('writes an address that reads back the same, leaving out what is the default', () => {
    expect(compareHref({ view: 'all', sort: 'gap_desc', page: 1 })).toBe('/compare')
    const view = { runId: 3, view: 'shown_only', sort: 'gap_asc', page: 4 } as const
    expect(compareHref(view)).toBe('/compare?run=3&view=shown_only&sort=gap_asc&page=4')
    const query = Object.fromEntries(new URL(compareHref(view), 'http://localhost').searchParams)
    expect(parseCompareView(query)).toEqual(view)
  })

  it('reads a size group and a row to draw, and drops ones that do not validate', () => {
    expect(parseCompareView({ size: 'AA', row: '12' })).toMatchObject({ size: 'AA', rowId: 12 })
    expect(parseCompareView({ size: 'Coin and button' })).toMatchObject({ size: 'Coin and button' })
    const dropped = parseCompareView({ size: 'x'.repeat(65), row: '-1' })
    expect('size' in dropped).toBe(false)
    expect('rowId' in dropped).toBe(false)
    expect('size' in parseCompareView({ size: '' })).toBe(false)
    expect(compareHref({ view: 'compared', size: 'Coin and button', rowId: 7 })).toBe('/compare?view=compared&size=Coin+and+button&row=7')
  })

  it('keeps a group only when it is one of the run’s profile’s, whatever the address says', () => {
    const batteries = BATTERY_GROUPS
    const bags = [
      { key: 'kitchen', label: 'Kitchen' },
      { key: 'contractor', label: 'Contractor' },
    ]
    expect(groupKeyOf(batteries, 'Coin and button')).toBe('Coin and button')
    expect(groupKeyOf(batteries, 'XL')).toBeUndefined()
    expect(groupKeyOf(batteries, 'kitchen')).toBeUndefined()
    expect(groupKeyOf(bags, 'kitchen')).toBe('kitchen')
    // A key is matched as it is written: a label is not a key.
    expect(groupKeyOf(bags, 'Kitchen')).toBeUndefined()
    expect(groupKeyOf(bags, undefined)).toBeUndefined()
  })

  it('reads a category and writes it first, leaving it out when it is the default', () => {
    expect(parseCompareView({ category: 'trash-bags', size: 'kitchen' })).toMatchObject({ category: 'trash-bags', size: 'kitchen' })
    expect('category' in parseCompareView({ category: 'Trash Bags' })).toBe(false)
    expect('category' in parseCompareView({})).toBe(false)
    const view = { category: 'light-bulbs', runId: 4, view: 'cheaper', sort: 'gap_desc', page: 1, size: 'a19' } as const
    expect(compareHref(view)).toBe('/compare?category=light-bulbs&run=4&view=cheaper&size=a19')
    expect(parseCompareView(Object.fromEntries(new URL(compareHref(view), 'http://localhost').searchParams))).toEqual(view)
    expect(compareHref({ category: undefined, view: 'cheaper' })).toBe('/compare?view=cheaper')
  })
})
