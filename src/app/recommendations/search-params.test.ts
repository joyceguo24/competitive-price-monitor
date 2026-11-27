import { describe, expect, it } from 'vitest'
import { exportHref, parseRecommendationsView, recommendationsHref } from './search-params'

describe('recommendations page address', () => {
  it('starts on the changes, largest weekly effect first, with no row open', () => {
    expect(parseRecommendationsView({})).toEqual({ runId: undefined, strategyId: undefined, view: 'changes', sort: 'effect', page: 1, openId: undefined })
  })

  it('reads the run, the strategy, the view, the order, the page and the open row', () => {
    expect(parseRecommendationsView({ run: '3', strategy: '2', view: 'hold', sort: 'margin', page: '5', open: '41' })).toEqual({ runId: 3, strategyId: 2, view: 'hold', sort: 'margin', page: 5, openId: 41 })
  })

  it('ignores a value that is not valid, never passing it on', () => {
    expect(parseRecommendationsView({ run: '-1', strategy: 'match', view: 'everything', sort: 'price', page: '0', open: '<script>' })).toEqual({
      runId: undefined,
      strategyId: undefined,
      view: 'changes',
      sort: 'effect',
      page: 1,
      openId: undefined,
    })
  })

  it('writes an address that reads back the same, leaving out what is the default', () => {
    expect(recommendationsHref({ view: 'changes', sort: 'effect', page: 1 })).toBe('/recommendations')
    const view = { runId: 3, strategyId: 2, view: 'all', sort: 'title', page: 2, openId: 41 } as const
    expect(recommendationsHref(view)).toBe('/recommendations?run=3&strategy=2&view=all&sort=title&page=2&open=41')
    const query = Object.fromEntries(new URL(recommendationsHref(view), 'http://localhost').searchParams)
    expect(parseRecommendationsView(query)).toEqual(view)
  })

  it('writes the address of the export for a run and a strategy', () => {
    expect(exportHref(3, 2)).toBe('/api/recommendations/export?run=3&strategy=2')
  })
})
