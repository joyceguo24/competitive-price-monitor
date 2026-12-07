import { ratioBps } from '../money/money'
import { sum } from '../numbers/sum'
import type { AcceptedStatus, ComparedMatchType, ComparisonFlag, ComparisonPosition, ExclusionReason } from './types'

/**
 * The comparison KPIs (REQUIREMENTS 7.2, design doc 9.4), from one
 * competitor's rows of one run.
 *
 * The population is every row with no exclusion reason: an accepted same-item
 * or other-pack match, both prices usable, pack sizes within bounds. The same
 * figures are reported for the same-item matches alone, because a larger pack
 * costs less a unit and an other-pack comparison carries that difference.
 */

export type KpiRow = Readonly<{
  position: ComparisonPosition
  exclusionReason: ExclusionReason | null
  matchType: ComparedMatchType | null
  matchStatus: AcceptedStatus | null
  selfPriceCents: number | null
  competitorEquivPriceCents: number | null
  /** Simulated weekly units. Null for a product with no cost row. */
  weeklyUnits: number | null
  flags: readonly ComparisonFlag[]
}>

export type PopulationKpis = Readonly<{
  products: number
  cheaper: number
  parity: number
  pricier: number
  /** Share of the population where we are cheaper, in basis points. Null for an empty population. */
  winRateBps: number | null
  parityRateBps: number | null
  /** Sum of our prices ÷ sum of their equivalent prices, in basis points: 10,000 is parity, below it we are cheaper. */
  priceIndexBps: number | null
  /** The same, each product weighted by its simulated weekly units. */
  weightedPriceIndexBps: number | null
  /** How many products the weighted index covers: those with a volume above zero. */
  weightedProducts: number
}>

export type ComparisonKpis = Readonly<{
  inScopeProducts: number
  population: PopulationKpis
  sameItem: PopulationKpis
  /** Population ÷ in-scope products. */
  coverageBps: number | null
  /** The population plus the products compared with a similar product only. */
  withComparable: number
  coverageWithComparableBps: number | null
  matchTypes: Readonly<Record<ComparedMatchType | 'none', number>>
  matchStatuses: Readonly<Record<AcceptedStatus, number>>
  excluded: Readonly<Partial<Record<ExclusionReason, number>>>
  /** Within the population. */
  flags: Readonly<Partial<Record<ComparisonFlag, number>>>
}>

type Priced = Readonly<{ ours: number; theirs: number; units: number | null; position: ComparisonPosition }>

const share = (part: number, whole: number): number | null => (whole === 0 ? null : ratioBps(part, whole))

function countBy<K extends string>(keys: readonly K[]): Readonly<Partial<Record<K, number>>> {
  return keys.reduce<Partial<Record<K, number>>>((counts, key) => ({ ...counts, [key]: (counts[key] ?? 0) + 1 }), {})
}

function pricedOf(rows: readonly KpiRow[]): readonly Priced[] {
  return rows.flatMap((row) => (row.selfPriceCents === null || row.competitorEquivPriceCents === null ? [] : [{ ours: row.selfPriceCents, theirs: row.competitorEquivPriceCents, units: row.weeklyUnits, position: row.position }]))
}

function summarizePopulation(rows: readonly KpiRow[]): PopulationKpis {
  const priced = pricedOf(rows)
  const weighted = priced.flatMap((row) => (row.units !== null && row.units > 0 ? [{ ...row, units: row.units }] : []))
  const count = (position: ComparisonPosition): number => priced.filter((row) => row.position === position).length
  return {
    products: priced.length,
    cheaper: count('cheaper'),
    parity: count('parity'),
    pricier: count('pricier'),
    winRateBps: share(count('cheaper'), priced.length),
    parityRateBps: share(count('parity'), priced.length),
    priceIndexBps: share(sum(priced.map((row) => row.ours)), sum(priced.map((row) => row.theirs))),
    weightedPriceIndexBps: share(sum(weighted.map((row) => row.ours * row.units)), sum(weighted.map((row) => row.theirs * row.units))),
    weightedProducts: weighted.length,
  }
}

export function summarizeComparisons(rows: readonly KpiRow[]): ComparisonKpis {
  const population = rows.filter((row) => row.exclusionReason === null)
  const withComparable = population.length + rows.filter((row) => row.exclusionReason === 'comparable_only').length
  const types = countBy(rows.map((row) => row.matchType ?? 'none'))
  const statuses = countBy(rows.flatMap((row) => row.matchStatus ?? []))
  return {
    inScopeProducts: rows.length,
    population: summarizePopulation(population),
    sameItem: summarizePopulation(population.filter((row) => row.matchType === 'exact')),
    coverageBps: share(population.length, rows.length),
    withComparable,
    coverageWithComparableBps: share(withComparable, rows.length),
    matchTypes: { exact: types.exact ?? 0, equivalent: types.equivalent ?? 0, comparable: types.comparable ?? 0, none: types.none ?? 0 },
    matchStatuses: { auto_accepted: statuses.auto_accepted ?? 0, approved: statuses.approved ?? 0 },
    excluded: countBy(rows.flatMap((row) => row.exclusionReason ?? [])),
    flags: countBy(population.flatMap((row) => row.flags)),
  }
}
