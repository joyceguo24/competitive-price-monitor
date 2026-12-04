import { DEFAULTS } from '@/config/defaults'
import type { AppEnv } from '@/config/env'
import type { ProfileId } from '@/core/profiles/types'
import type { CallFacts } from './call-facts-text'

/**
 * What a run of a category may spend from the data API, from the settings,
 * before the run starts. The number of searches is the worker's to work out,
 * so the dialog gives what one search may cost, not a total. A category of
 * another profile than batteries is capped lower, as the collect step caps it
 * (`DEFAULTS.serpApi.categoryLimits`), so the dialog never overstates what a
 * start spends. Read on the server: only the three numbers go to the browser.
 */
export function callFacts(env: Pick<AppEnv, 'serpApiMaxDetailCallsPerRun' | 'serpApiMonthlyCallBudget'>, profile: ProfileId): CallFacts {
  const caps = profile === 'batteries' ? undefined : DEFAULTS.serpApi.categoryLimits[profile]
  const pages = DEFAULTS.serpApi.maxPagesPerQuery
  const productCalls = env.serpApiMaxDetailCallsPerRun ?? DEFAULTS.serpApi.maxDetailCallsPerRun
  return {
    pagesPerSearch: Math.min(pages, caps?.maxPagesPerQuery ?? pages),
    productCallsPerRun: Math.min(productCalls, caps?.maxDetailCallsPerRun ?? productCalls),
    monthlyBudget: env.serpApiMonthlyCallBudget,
  }
}
