import type { JobStage } from '@/core/runs/plan'

/**
 * What a reader of a run's page must know about the counts of a step that
 * rest on made-up data. Null for a step that priced nothing (another step, a
 * stand-in job of an older build, a job that stopped before it counted), or
 * whose counts rest on no made-up data.
 *
 * Costs and weekly volumes are always simulated. Our own prices are made up
 * when the step says how many of our products carry the Simulated mark. A job
 * of an older build did not count them: that is said, not passed over, so its
 * counts are never read as resting on recorded prices.
 */

const COSTS = 'Simulated: every cost and weekly volume here is made up. No real cost is on file.'
const FLOOR_ONLY = 'Simulated: costs are made up, so the margin floor behind these counts is illustrative.'
const NOT_RECORDED = 'Whether our prices were made up was not recorded for this job. Compare the run again to have it counted.'

const markedText = (madeUp: number): string => `(${madeUp} ${madeUp === 1 ? 'product' : 'products'} marked Simulated)`

function comparisonNote(madeUp: number | undefined): string | null {
  if (madeUp === undefined) return NOT_RECORDED
  if (madeUp === 0) return null
  return `Simulated: our prices are made up for development ${markedText(madeUp)}. These counts show how the comparison behaves and say nothing about real prices.`
}

function recommendationNote(madeUp: number | undefined): string {
  if (madeUp === undefined) return `${FLOOR_ONLY} ${NOT_RECORDED}`
  if (madeUp === 0) return FLOOR_ONLY
  return `Simulated: costs are made up, and so are our prices ${markedText(madeUp)}. These counts show how the rules behave and say nothing about real prices.`
}

export function simulatedNote(stage: JobStage, stats: Readonly<Record<string, number>>): string | null {
  // Each of the three steps counts the products it priced first. Without that count the job did none of the work, and with none priced it has no figure to mark.
  if (!stats.priced_products) return null
  if (stage === 'simulate_costs') return COSTS
  if (stage === 'compare') return comparisonNote(stats.simulated_products)
  if (stage === 'recommend') return recommendationNote(stats.simulated_products)
  return null
}
