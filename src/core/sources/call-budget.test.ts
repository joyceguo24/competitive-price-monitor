import { describe, expect, it } from 'vitest'
import { availableCalls, startOfUtcMonth } from './call-budget'

const LOCAL = { monthlyBudget: 250, usedThisMonth: 40, hourlyLimit: 50, usedThisHour: 10 }

describe('availableCalls', () => {
  it('is the smallest of what is left this month and this hour', () => {
    expect(availableCalls(LOCAL, null)).toBe(40)
    expect(availableCalls({ ...LOCAL, usedThisMonth: 230 }, null)).toBe(20)
  })

  it('never exceeds what the provider says is left', () => {
    expect(availableCalls(LOCAL, { searchesLeft: 7, hourlyLeft: null })).toBe(7)
    expect(availableCalls(LOCAL, { searchesLeft: 200, hourlyLeft: 3 })).toBe(3)
    expect(availableCalls(LOCAL, { searchesLeft: 200, hourlyLeft: 45 })).toBe(40)
  })

  it('is never negative', () => {
    expect(availableCalls({ ...LOCAL, usedThisMonth: 300 }, null)).toBe(0)
    expect(availableCalls(LOCAL, { searchesLeft: -1, hourlyLeft: null })).toBe(0)
  })
})

describe('startOfUtcMonth', () => {
  it('is midnight UTC on the first of the month', () => {
    expect(startOfUtcMonth(Date.UTC(2026, 10, 24, 15, 30))).toBe(Date.UTC(2026, 10, 1))
    expect(startOfUtcMonth(Date.UTC(2026, 11, 1, 0, 0, 0))).toBe(Date.UTC(2026, 11, 1))
  })
})
