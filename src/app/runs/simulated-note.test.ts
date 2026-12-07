import { describe, expect, it } from 'vitest'
import { simulatedNote } from './simulated-note'

describe('simulatedNote', () => {
  it('marks the counts of the cost step, which are made up whatever the prices are', () => {
    expect(simulatedNote('simulate_costs', { priced_products: 77, costs_generated: 77 })).toBe('Simulated: every cost and weekly volume here is made up. No real cost is on file.')
  })

  it('marks the counts of a comparison of made-up prices, and leaves one of recorded prices unmarked', () => {
    expect(simulatedNote('compare', { priced_products: 77, simulated_products: 77, compared: 65 })).toBe(
      'Simulated: our prices are made up for development (77 products marked Simulated). These counts show how the comparison behaves and say nothing about real prices.',
    )
    expect(simulatedNote('compare', { priced_products: 2, simulated_products: 1 })).toContain('(1 product marked Simulated)')
    expect(simulatedNote('compare', { priced_products: 2, simulated_products: 0, compared: 2 })).toBeNull()
  })

  it('always marks the counts of the recommendations, which rest on simulated costs', () => {
    expect(simulatedNote('recommend', { priced_products: 2, simulated_products: 0, price_decreases: 1 })).toBe('Simulated: costs are made up, so the margin floor behind these counts is illustrative.')
    expect(simulatedNote('recommend', { priced_products: 77, simulated_products: 77, price_decreases: 25 })).toBe(
      'Simulated: costs are made up, and so are our prices (77 products marked Simulated). These counts show how the rules behave and say nothing about real prices.',
    )
  })

  it('does not call prices recorded when a job of an older build never counted the made-up ones', () => {
    const unknown = 'Whether our prices were made up was not recorded for this job. Compare the run again to have it counted.'
    expect(simulatedNote('compare', { priced_products: 2, compared: 2 })).toBe(unknown)
    expect(simulatedNote('recommend', { priced_products: 2, price_decreases: 1 })).toBe(`Simulated: costs are made up, so the margin floor behind these counts is illustrative. ${unknown}`)
  })

  it('says nothing for a step that priced nothing: a placeholder of an older build, a job that stopped first, or another step', () => {
    expect(simulatedNote('recommend', {})).toBeNull()
    expect(simulatedNote('simulate_costs', {})).toBeNull()
    // What the stand-in jobs of the first runs counted, before these steps were built.
    expect(simulatedNote('simulate_costs', { ticks: 3 })).toBeNull()
    expect(simulatedNote('compare', { ticks: 3 })).toBeNull()
    expect(simulatedNote('recommend', { ticks: 3 })).toBeNull()
    expect(simulatedNote('match', { pairs: 463 })).toBeNull()
    expect(simulatedNote('acquire', { priced_products: 5, simulated_products: 5 })).toBeNull()
  })

  it('says nothing for a step that found no product of ours to price', () => {
    expect(simulatedNote('simulate_costs', { priced_products: 0, costs_generated: 0 })).toBeNull()
    expect(simulatedNote('compare', { priced_products: 0, simulated_products: 0, compared: 0 })).toBeNull()
    expect(simulatedNote('recommend', { priced_products: 0, simulated_products: 0, recommendations: 0 })).toBeNull()
    // An older job that priced nothing counted no made-up products either: there is nothing to say about it.
    expect(simulatedNote('recommend', { priced_products: 0 })).toBeNull()
  })
})
