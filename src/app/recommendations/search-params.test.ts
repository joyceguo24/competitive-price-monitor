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

  it('reads a category and writes it first, leaving it out when it is the default', () => {
    expect(parseRecommendationsView({ category: 'power-tools', view: 'all' })).toMatchObject({ category: 'power-tools', view: 'all' })
    expect('category' in parseRecommendationsView({ category: 'power tools' })).toBe(false)
    const view = { category: 'trash-bags', runId: undefined, strategyId: 2, view: 'hold', sort: 'title', page: 3, openId: 8 } as const
    expect(recommendationsHref(view)).toBe('/recommendations?category=trash-bags&strategy=2&view=hold&sort=title&page=3&open=8')
    expect(parseRecommendationsView(Object.fromEntries(new URL(recommendationsHref(view), 'http://localhost').searchParams))).toEqual(view)
    expect(recommendationsHref({ category: undefined })).toBe('/recommendations')
  })

  it('writes the address of the export for a run and a strategy', () => {
    expect(exportHref(3, 2)).toBe('/api/recommendations/export?run=3&strategy=2')
  })
})
