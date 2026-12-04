import type { PriceSource } from '@/db/queries/pipeline-status'

/**
 * What a run collects, in words, from the retailers it collects from: so the
 * Pipeline page names Fleet Farm's own pages or Lowe's price sheets, whichever
 * this database holds as ours, and the store the data API is asked about.
 */

/** "Fleet Farm's", "Lowe's" (already one), "Jones'". */
export const possessive = (name: string): string => (name.endsWith("'s") ? name : name.endsWith('s') ? `${name}'` : `${name}'s`)

function clauseOf(source: PriceSource): string {
  if (source.acquireMode === 'direct') return `reads ${possessive(source.name)} own product pages (as its robots.txt allows)`
  if (source.acquireMode === 'import') return `reads ${possessive(source.name)} price sheets`
  return `asks the data API for ${source.name} prices${source.storeId === null ? '' : ` at store ${source.storeId}`}`
}

/** "a", "a and b", "a, b and c". */
const listed = (parts: readonly string[]): string =>
  parts.length <= 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1) ?? ''}`

/** How the Collect step gets its prices: "reads Fleet Farm's own product pages, … and asks the data API for …". */
export function collectingText(sources: readonly PriceSource[]): string {
  return sources.length === 0 ? 'collects nothing: no retailer is switched on' : listed(sources.map(clauseOf))
}

/** Whether a run spends paid calls: only the data API is paid for. */
export const spendsPaidCalls = (sources: readonly PriceSource[]): boolean => sources.some((source) => source.acquireMode === 'api')
