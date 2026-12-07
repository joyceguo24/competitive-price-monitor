import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '@/config/defaults'
import { loadEnv } from '@/config/env'
import { callFacts } from './call-facts'
import { callFactsText } from './call-facts-text'

describe('what a run spends from the data API, as the start dialog says it', () => {
  it('takes the most pages one search may read, the product calls a run may make, and the monthly budget', () => {
    expect(callFacts(loadEnv({}), 'batteries')).toEqual({
      pagesPerSearch: DEFAULTS.serpApi.maxPagesPerQuery,
      productCallsPerRun: DEFAULTS.serpApi.maxDetailCallsPerRun,
      monthlyBudget: 250,
    })
  })

  it('follows the settings that change the product calls and the budget', () => {
    const facts = callFacts(loadEnv({ SERPAPI_MAX_DETAIL_CALLS_PER_RUN: '0', SERPAPI_MONTHLY_CALL_BUDGET: '1000' }), 'batteries')
    expect(facts).toMatchObject({ productCallsPerRun: 0, monthlyBudget: 1000 })
  })

  it('caps another category as its collection is capped, never above the settings', () => {
    const { categoryLimits } = DEFAULTS.serpApi
    expect(callFacts(loadEnv({}), 'trash_bags')).toEqual({ pagesPerSearch: categoryLimits.trash_bags.maxPagesPerQuery, productCallsPerRun: categoryLimits.trash_bags.maxDetailCallsPerRun, monthlyBudget: 250 })
    expect(callFacts(loadEnv({}), 'power_tools')).toMatchObject({ pagesPerSearch: categoryLimits.power_tools.maxPagesPerQuery, productCallsPerRun: categoryLimits.power_tools.maxDetailCallsPerRun })
    // A setting below the category's cap still wins.
    expect(callFacts(loadEnv({ SERPAPI_MAX_DETAIL_CALLS_PER_RUN: '1' }), 'light_bulbs').productCallsPerRun).toBe(1)
  })

  it('says it in one sentence, as upper bounds, with the counts in words that fit them', () => {
    expect(callFactsText({ pagesPerSearch: 25, productCallsPerRun: 25, monthlyBudget: 250 })).toBe(
      'Each search takes up to 25 calls, and a run makes up to 25 product calls, from a budget of 250 calls a month.',
    )
    expect(callFactsText({ pagesPerSearch: 1, productCallsPerRun: 1, monthlyBudget: 1 })).toBe(
      'Each search takes up to 1 call, and a run makes up to 1 product call, from a budget of 1 call a month.',
    )
    expect(callFactsText({ pagesPerSearch: 25, productCallsPerRun: 0, monthlyBudget: 250 })).toBe('Each search takes up to 25 calls, from a budget of 250 calls a month.')
  })
})
