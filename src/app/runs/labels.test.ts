import { describe, expect, it } from 'vitest'
import { REVIEW_REASONS } from '@/core/match/outcome'
import { SCOPE_REASONS } from '@/core/normalize/types'
import { isNamedStat, statLabel, statValue } from './labels'

describe('names of the figures on a run page', () => {
  it('names what collecting from the data API reports', () => {
    expect(statLabel('tasks')).toBe('Calls planned')
    expect(statLabel('tasks_done')).toBe('Calls answered with a usable response')
    expect(statLabel('listing_pages_expected')).toBe('Search pages expected')
    expect(statLabel('product_calls_deferred')).toBe('Product calls left for a later run')
  })

  it('names what reading the responses reports, and says what became of a product no longer found', () => {
    expect(statLabel('responses')).toBe('Responses read')
    expect(statLabel('unreadable')).toBe('Responses that could not be read')
    expect(statLabel('product_records')).toBe('Product records read')
    expect(statLabel('delisted')).toBe('Products marked no longer listed')
    expect(statLabel('delist_held')).toBe('Delistings held back to be checked')
    expect(statLabel('parse_yield_bps')).toBe('Products that could be read')
    expect(statLabel('hidden_prices')).toBe('Products shown without a price')
  })

  it('names the count a placeholder job leaves behind', () => {
    // Left by the steps that were placeholders in an older build, and by a collect job that names no retailer.
    expect(statLabel('ticks')).toBe('Steps of a placeholder job, which did no work')
  })

  it('names every figure a job builds from a list of reasons, whether or not a run has met the reason yet', () => {
    const built = [...SCOPE_REASONS.map((reason) => `out_${reason}`), ...REVIEW_REASONS.map((reason) => `review_${reason}`)]
    expect(built.length).toBeGreaterThan(20)
    expect(built.filter((key) => !isNamedStat(key))).toEqual([])
  })

  it('shows a figure it has no name for under its own key, and can tell the two apart', () => {
    expect(statLabel('some_new_count')).toBe('some new count')
    expect(isNamedStat('some_new_count')).toBe(false)
    expect(isNamedStat('calls')).toBe(true)
    // A name every object inherits is not a figure, and is printed as the key it is.
    expect(isNamedStat('toString')).toBe(false)
    expect(statLabel('constructor')).toBe('constructor')
  })

  it('writes a share that is stored in parts of ten thousand as a percentage, and any other figure as it is', () => {
    expect(statValue('parse_yield_bps', 10_000)).toBe('100%')
    expect(statValue('parse_yield_bps', 9_512)).toBe('95.1%')
    expect(statValue('calls', 45)).toBe('45')
    expect(statValue('adjudication_cost_cents', 120)).toBe('120')
  })
})
