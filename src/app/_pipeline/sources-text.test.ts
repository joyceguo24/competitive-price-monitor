import { describe, expect, it } from 'vitest'
import { collectingText, possessive, spendsPaidCalls } from './sources-text'

const FLEET_FARM = { name: 'Fleet Farm', role: 'self', acquireMode: 'direct', storeId: null } as const
const LOWES = { name: "Lowe's", role: 'self', acquireMode: 'import', storeId: '1234' } as const
const HOME_DEPOT = { name: 'The Home Depot', role: 'competitor', acquireMode: 'api', storeId: '4928' } as const

describe('what a run collects, in words', () => {
  it("names our retailer's own pages or its price sheets, then the data API and its store", () => {
    expect(collectingText([FLEET_FARM, HOME_DEPOT])).toBe("reads Fleet Farm's own product pages (as its robots.txt allows) and asks the data API for The Home Depot prices at store 4928")
    expect(collectingText([LOWES, HOME_DEPOT])).toBe("reads Lowe's price sheets and asks the data API for The Home Depot prices at store 4928")
    expect(collectingText([LOWES, FLEET_FARM, { ...HOME_DEPOT, storeId: null }])).toBe(
      "reads Lowe's price sheets, reads Fleet Farm's own product pages (as its robots.txt allows) and asks the data API for The Home Depot prices",
    )
    expect(collectingText([FLEET_FARM])).toBe("reads Fleet Farm's own product pages (as its robots.txt allows)")
    expect(collectingText([])).toBe('collects nothing: no retailer is switched on')
  })

  it('writes a possessive the way the name wants it', () => {
    expect(possessive('Fleet Farm')).toBe("Fleet Farm's")
    expect(possessive("Lowe's")).toBe("Lowe's")
    expect(possessive('Jones')).toBe("Jones'")
  })

  it('says a run spends paid calls only when the data API is asked', () => {
    expect(spendsPaidCalls([FLEET_FARM, HOME_DEPOT])).toBe(true)
    expect(spendsPaidCalls([FLEET_FARM])).toBe(false)
  })
})
