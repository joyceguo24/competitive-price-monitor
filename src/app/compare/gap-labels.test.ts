import { describe, expect, it } from 'vitest'
import { binLabel } from './gap-labels'

describe('the label of a bin of gaps', () => {
  it('names an open end, and a closed bin by its two ends with their signs', () => {
    expect(binLabel({ fromBps: null, toBps: -3_000, count: 1 })).toBe('Below -30%')
    expect(binLabel({ fromBps: 3_000, toBps: null, count: 1 })).toBe('+30% or more')
    expect(binLabel({ fromBps: -500, toBps: 0, count: 1 })).toBe('-5% to 0%')
    expect(binLabel({ fromBps: 0, toBps: 500, count: 1 })).toBe('0% to +5%')
    expect(binLabel({ fromBps: 250, toBps: 750, count: 1 })).toBe('+2.5% to +7.5%')
  })
})
