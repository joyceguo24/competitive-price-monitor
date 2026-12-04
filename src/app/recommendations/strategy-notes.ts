import type { StrategyFigures } from '@/db/queries/pricing-run'
import { withArticle } from '../_profiles/articles'

/**
 * What a reader should know about a strategy's counts beyond the counts
 * themselves, each a sentence: prices raised to the margin floor, changes
 * resting on another pack size, and prices the strategy leaves alone for a
 * reason that is a setting of the strategy, not a gap in the data. The unit
 * of a pack is the run's category's: a cell, a bag, a bulb.
 *
 * The holds counted here are holds. A price below its margin floor is raised
 * to it whatever its match, and is counted with the floor corrections.
 */

type NotedFigures = Pick<StrategyFigures, 'floor_corrections' | 'other_pack_moves' | 'reasons' | 'actsOn'>
type MatchKind = NonNullable<StrategyFigures['actsOn']>[number]

/** "1 cut", "3 cuts": a count with the word that fits it. */
export const counted = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`

/** A match of each kind as the only one a product has, in the order the run prefers them. */
const KINDS: readonly (readonly [kind: MatchKind, words: string])[] = [
  ['exact', 'the same item'],
  ['equivalent', 'another pack size'],
  ['comparable', 'a comparable product'],
]

/** The kinds of match the strategy leaves alone, in words. No kind is named when the strategy's settings are not known. */
function leftAlone(actsOn: NotedFigures['actsOn']): string {
  const kinds = actsOn === null ? [] : KINDS.filter(([kind]) => !actsOn.includes(kind)).map(([, words]) => words)
  return kinds.length === 0 ? 'of a kind this strategy does not act on' : `${kinds.join(' or ')}, which this strategy does not act on`
}

export function strategyNotes(figures: NotedFigures, unit: string): readonly string[] {
  const unacted = figures.reasons.match_type_not_allowed ?? 0
  const doubted = figures.reasons.competitor_price_in_doubt ?? 0
  return [
    figures.floor_corrections === 0 ? null : `${counted(figures.floor_corrections, 'price is', 'prices are')} below the margin floor now and raised to it.`,
    figures.other_pack_moves === 0 ? null : `${counted(figures.other_pack_moves, 'change rests', 'changes rest')} on a match with another pack size, where the price of ${withArticle(unit)} differs by pack size alone.`,
    unacted === 0 ? null : `${counted(unacted, 'price holds because its', 'prices hold because their')} only match is ${leftAlone(figures.actsOn)}.`,
    doubted === 0 ? null : `${counted(doubted, 'price holds', 'prices hold')} because the competitor’s price is in doubt: it stands apart from another pack size, and its stock is not shown.`,
  ].filter((note) => note !== null)
}
