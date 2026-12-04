import { describe, expect, it } from 'vitest'
import { compareHref, parseCompareView } from './search-params'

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
    const dropped = parseCompareView({ size: 'XL', row: '-1' })
    expect('size' in dropped).toBe(false)
    expect('rowId' in dropped).toBe(false)
    expect(compareHref({ view: 'compared', size: 'Coin and button', rowId: 7 })).toBe('/compare?view=compared&size=Coin+and+button&row=7')
  })
})
