import { and, asc, desc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm'
import { basisKeyOf, decisionBasisOf, type DecisionBasis } from '@/core/match/outcome'
import { evidenceOf } from '@/core/match/rules'
import type { EvidenceSide, MatchRule } from '@/core/match/types'
import type { Verdict } from '@/core/match/verdict'
import type { ProfileId } from '@/core/profiles/types'
import type { Executor } from '../connection'
import { matchEvidenceSchema, readJsonColumn } from '../json-columns'
import { toMatchCandidate } from '../match-candidate'
import { pairInCategory } from './category-scope'
import type { Match } from '../repositories/matches'
import type { Product } from '../repositories/products'
import { matches, priceObservations, products, retailers } from '../schema'

/**
 * What the Matches page shows (design doc 7.5): pairs of our product and a
 * competitor's, each side with its attributes as they are now, the evidence
 * for the match, and for a decided pair what has changed since the decision.
 */

/** `queue`: waiting for a person. `audit`: settled without one (accepted as the same item or the same product, or settled either way by the adjudicator) and not yet looked at. */
export const MATCH_VIEWS = ['queue', 'audit', 'all'] as const
export type MatchView = (typeof MATCH_VIEWS)[number]

/**
 * `inForceOnly` leaves out pairs that no longer stand (superseded): for showing what a product is paired with now.
 * `categoryId` keeps to the pairs whose product of ours belongs to that root category, in the counts as in the list.
 * A list narrowed to one pair or one product shows it whatever its category: the address names it outright.
 */
export type MatchFilters = Readonly<{ view: MatchView; matchId?: number; productId?: number; inForceOnly?: boolean; categoryId?: number }>

export type MatchSide = Readonly<{
  productId: number
  title: string
  retailerName: string
  externalId: string
  url: string
  isSimulated: boolean
  isDelisted: boolean
  /** The profile that read the product, which says what its three keys mean. */
  profile: ProfileId
  /** The attributes as they are now, which may differ from what the stored evidence recorded. */
  values: EvidenceSide
  /** The newest price, when one is shown. */
  priceCents: number | null
}>

/** A value a decision rested on that is different now. */
export type BasisChange = Readonly<{ side: 'source' | 'target'; field: keyof DecisionBasis; was: string | number | null; now: string | number | null }>

export type MatchRow = Readonly<{
  id: number
  updatedAt: number
  /** Both products' deciding values as shown, sent back with a decision so it is refused if they have changed. */
  basisKey: string
  matchType: Match['matchType']
  status: Match['status']
  confidence: number
  method: Match['method']
  /** Null when the stored evidence cannot be read. */
  rule: MatchRule | null
  reviewReason: string | null
  needsRecheck: boolean
  packRatioBps: number | null
  reviewNote: string | null
  reviewedAt: number | null
  source: MatchSide
  target: MatchSide
  verdict: Verdict | null
  changes: readonly BasisChange[]
}>

export type MatchList = Readonly<{
  /** How many pairs each view holds, before any other filter. */
  counts: Readonly<Record<MatchView, number>>
  /** Pairs matching the filters; `rows` holds at most the page limit of them. */
  matching: number
  rows: readonly MatchRow[]
  /** Some pair involves a made-up development product. */
  hasSimulated: boolean
}>

const VIEW_CONDITIONS: Readonly<Record<MatchView, SQL | undefined>> = {
  queue: or(eq(matches.status, 'needs_review'), eq(matches.needsRecheck, true)),
  audit: or(
    and(eq(matches.status, 'auto_accepted'), inArray(matches.matchType, ['exact', 'equivalent'])),
    // Whatever the adjudicator settled on its own, a turned-down pair included: nothing a model decided stays out of sight.
    and(eq(matches.method, 'llm'), inArray(matches.status, ['auto_accepted', 'auto_rejected'])),
  ),
  all: undefined,
}

const conditionsOf = (filters: MatchFilters): SQL | undefined =>
  and(
    VIEW_CONDITIONS[filters.view],
    filters.matchId === undefined ? undefined : eq(matches.id, filters.matchId),
    filters.productId === undefined ? undefined : or(eq(matches.sourceProductId, filters.productId), eq(matches.targetProductId, filters.productId)),
    filters.inForceOnly === true ? ne(matches.status, 'superseded') : undefined,
  )

const countWhere = (executor: Executor, condition: SQL | undefined): number =>
  executor.select({ count: sql<number>`count(*)` }).from(matches).where(condition).get()?.count ?? 0

type ProductInfo = Readonly<{ product: Product; retailerName: string; priceCents: number | null }>

function loadProducts(executor: Executor, ids: readonly number[]): ReadonlyMap<number, ProductInfo> {
  if (ids.length === 0) return new Map()
  // The newest observation of a product that no later parser version has replaced.
  const latest = sql`${priceObservations.id} = (
    select o.id from price_observations o
    where o.product_id = ${products.id} and o.superseded_at is null
    order by o.observed_at desc, o.id desc limit 1
  )`
  const rows = executor
    .select({ product: products, retailerName: retailers.name, priceStatus: priceObservations.priceStatus, priceCents: priceObservations.priceCents })
    .from(products)
    .innerJoin(retailers, eq(retailers.id, products.retailerId))
    .leftJoin(priceObservations, and(eq(priceObservations.productId, products.id), isNull(priceObservations.supersededAt), latest))
    .where(inArray(products.id, [...ids]))
    .all()
  return new Map(rows.map((row) => [row.product.id, { product: row.product, retailerName: row.retailerName, priceCents: row.priceStatus === 'ok' ? row.priceCents : null }]))
}

function toSide({ product, retailerName, priceCents }: ProductInfo): MatchSide {
  const candidate = toMatchCandidate(product)
  return {
    productId: product.id,
    title: product.title,
    retailerName,
    externalId: product.externalId,
    url: product.url,
    isSimulated: product.isSimulated,
    isDelisted: product.status === 'delisted',
    profile: candidate.profile ?? 'batteries',
    values: evidenceOf(candidate),
    priceCents,
  }
}

function changesOf(side: BasisChange['side'], was: DecisionBasis, now: DecisionBasis): readonly BasisChange[] {
  const fields = ['brand', 'size', 'chemistry', 'pack_count', 'product_line'] as const
  return fields.flatMap((field) => (was[field] === now[field] ? [] : [{ side, field, was: was[field], now: now[field] }]))
}

function toRow(match: Match, source: MatchSide, target: MatchSide): MatchRow {
  const evidence = readJsonColumn(matchEvidenceSchema, match.evidence)
  const decidedOn = evidence?.decided_on ?? null
  return {
    id: match.id,
    updatedAt: match.updatedAt,
    basisKey: basisKeyOf(source.values, target.values),
    matchType: match.matchType,
    status: match.status,
    confidence: match.confidence,
    method: match.method,
    rule: evidence?.rule ?? null,
    reviewReason: match.reviewReason,
    needsRecheck: match.needsRecheck,
    packRatioBps: match.packRatioBps,
    reviewNote: match.reviewNote,
    reviewedAt: match.reviewedAt,
    source,
    target,
    verdict: evidence?.verdict ?? null,
    changes:
      decidedOn === null
        ? []
        : [...changesOf('source', decidedOn.source, decisionBasisOf(source.values)), ...changesOf('target', decidedOn.target, decisionBasisOf(target.values))],
  }
}

export function loadMatchList(executor: Executor, filters: MatchFilters, limit: number): MatchList {
  const category = filters.categoryId === undefined ? undefined : pairInCategory(executor, filters.categoryId)
  const isNarrowed = filters.matchId !== undefined || filters.productId !== undefined
  const condition = and(conditionsOf(filters), isNarrowed ? undefined : category)
  const found = executor
    .select()
    .from(matches)
    .where(condition)
    // Decisions to look at again come first; then our product, then the surest pairing of it.
    .orderBy(desc(matches.needsRecheck), asc(matches.sourceProductId), desc(matches.confidence), asc(matches.targetProductId))
    .limit(limit)
    .all()
  const byId = loadProducts(executor, [...new Set(found.flatMap((match) => [match.sourceProductId, match.targetProductId]))])
  const rows = found.flatMap((match) => {
    const [source, target] = [byId.get(match.sourceProductId), byId.get(match.targetProductId)]
    return source === undefined || target === undefined ? [] : [toRow(match, toSide(source), toSide(target))]
  })
  const simulated = executor
    .select({ id: matches.id })
    .from(matches)
    .innerJoin(products, or(eq(products.id, matches.sourceProductId), eq(products.id, matches.targetProductId)))
    .where(and(eq(products.isSimulated, true), category))
    .limit(1)
    .get()
  return {
    counts: {
      queue: countWhere(executor, and(VIEW_CONDITIONS.queue, category)),
      audit: countWhere(executor, and(VIEW_CONDITIONS.audit, category)),
      all: countWhere(executor, category),
    },
    matching: countWhere(executor, condition),
    rows,
    hasSimulated: simulated !== undefined,
  }
}
