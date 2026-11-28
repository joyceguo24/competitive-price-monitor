import { describe, expect, it } from 'vitest'
import { SEED_STRATEGIES } from '@/config/seed-data'
import { strategySummary } from './strategy-summary'

const [match] = SEED_STRATEGIES

describe('strategy summary', () => {
  it('says the limits on a price, then which comparisons may move it', () => {
    expect(strategySummary(match.params)).toBe('15% margin floor, at most 15% change per run, prices end in .97 or .99. Acts on: same item. A competitor price in doubt holds ours.')
  })

  it('names every kind of match a strategy acts on', () => {
    expect(strategySummary({ ...match.params, eligible_match_types: ['exact', 'equivalent'] })).toContain('Acts on: same item; same product, another pack size.')
  })

  it('says when a price in doubt is only noted, and when any ending will do', () => {
    const loose = strategySummary({ ...match.params, hold_price_in_doubt: false, allowed_endings: [] })
    expect(loose).toBe('15% margin floor, at most 15% change per run, prices end in any cents. Acts on: same item. A competitor price in doubt moves ours, with a note.')
    expect(strategySummary({ ...match.params, allowed_endings: [5] })).toContain('prices end in .05.')
  })
})
