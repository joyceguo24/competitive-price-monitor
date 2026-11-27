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
})
