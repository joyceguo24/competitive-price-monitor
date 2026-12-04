import { DEFAULTS } from '@/config/defaults'
import type { AppEnv } from '@/config/env'
import type { CallFacts } from './call-facts-text'

/**
 * What a run may spend from the data API, from the settings, before the run
 * starts. The number of searches is the worker's to work out, so the dialog
 * gives what one search may cost, not a total. Read on the server: only the
 * three numbers go to the browser.
 */
export function callFacts(env: Pick<AppEnv, 'serpApiMaxDetailCallsPerRun' | 'serpApiMonthlyCallBudget'>): CallFacts {
  return {
    pagesPerSearch: DEFAULTS.serpApi.maxPagesPerQuery,
    productCallsPerRun: env.serpApiMaxDetailCallsPerRun ?? DEFAULTS.serpApi.maxDetailCallsPerRun,
    monthlyBudget: env.serpApiMonthlyCallBudget,
  }
}
