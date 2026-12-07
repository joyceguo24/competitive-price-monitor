import { and, asc, eq, inArray, notInArray, sql } from 'drizzle-orm'
import type { Executor } from '../connection'
import { matches, products } from '../schema'

/**
 * Product pairs and their review state (design doc 7.4 and 7.5).
 *
 * Two kinds of row live here. A row a run wrote (`auto_accepted`,
 * `auto_rejected`, `needs_review`, `superseded`) belongs to the runs: the
 * next run may rewrite it. A row a person decided (`approved`, `rejected`)
 * belongs to that person: no run changes it. That rule is written into each
 * statement below, not left to the caller, so no job can break it by mistake.
 * The one thing a run may do to a decided row is raise `needs_recheck`.
 */

export type Match = Readonly<typeof matches.$inferSelect>

export const DECIDED_STATUSES = ['approved', 'rejected'] as const satisfies readonly Match['status'][]
/** What a run may replace with `superseded`. */
const SUPERSEDABLE = ['auto_accepted', 'auto_rejected', 'needs_review'] as const satisfies readonly Match['status'][]
/** What a person may decide: anything the matching still stands behind, and their own earlier decisions. */
const DECIDABLE = [...SUPERSEDABLE, ...DECIDED_STATUSES] as const satisfies readonly Match['status'][]

export const isDecided = (match: Pick<Match, 'status'>): boolean => (DECIDED_STATUSES as readonly string[]).includes(match.status)

/** The columns a run sets for a pair. */
export type ProposedColumns = Readonly<{
  matchType: Match['matchType']
  confidence: number
  method: Match['method']
  packRatioBps: number | null
  evidence: string
  llmCallId: number | null
  algorithmVersion: number
  status: 'auto_accepted' | 'auto_rejected' | 'needs_review'
  reviewReason: string | null
}>

export type ProposedMatch = Readonly<{ sourceProductId: number; targetProductId: number }> & ProposedColumns

export const isSameProposal = (match: Match, proposed: ProposedColumns): boolean =>
  match.matchType === proposed.matchType &&
  match.confidence === proposed.confidence &&
  match.method === proposed.method &&
  match.packRatioBps === proposed.packRatioBps &&
  match.evidence === proposed.evidence &&
  match.llmCallId === proposed.llmCallId &&
  match.algorithmVersion === proposed.algorithmVersion &&
  match.status === proposed.status &&
  match.reviewReason === proposed.reviewReason

export type Decision = Readonly<{
  status: (typeof DECIDED_STATUSES)[number]
  matchType: Match['matchType']
  /** The evidence with the values the decision rests on written into it. */
  evidence: string
  note: string | null
}>

/**
 * A row's new `updated_at`: the time now, but always later than the stamp it
 * replaces. A person's decision is refused when the row changed after they
 * loaded it, and that check compares stamps, so two writes inside one
 * millisecond must still leave different ones.
 */
const nextStamp = (now: number) => sql<number>`max(${now}, ${matches.updatedAt} + 1)`

export function createMatchRepository(executor: Executor) {
  const productsOf = (retailerId: number) => executor.select({ id: products.id }).from(products).where(eq(products.retailerId, retailerId))

  return {
    findById: (id: number): Match | null => executor.select().from(matches).where(eq(matches.id, id)).get() ?? null,

    /** Every pair of one retailer's product with another's, whatever its state. */
    findBetween: (sourceRetailerId: number, targetRetailerId: number): readonly Match[] =>
      executor
        .select()
        .from(matches)
        .where(and(inArray(matches.sourceProductId, productsOf(sourceRetailerId)), inArray(matches.targetProductId, productsOf(targetRetailerId))))
        .orderBy(asc(matches.sourceProductId), asc(matches.targetProductId))
        .all(),

    /**
     * Stores what a run found for a pair: a new row, or the existing row
     * rewritten. A pair a person has decided is left exactly as it is; the
     * return value says whether anything was written.
     */
    writeProposed: (proposed: ProposedMatch, now: number): boolean => {
      const { sourceProductId, targetProductId, ...columns } = proposed
      const result = executor
        .insert(matches)
        .values({ sourceProductId, targetProductId, ...columns, createdAt: now, updatedAt: now })
        .onConflictDoUpdate({
          target: [matches.sourceProductId, matches.targetProductId],
          set: { ...columns, needsRecheck: false, reviewedAt: null, reviewNote: null, updatedAt: nextStamp(now) },
          setWhere: notInArray(matches.status, [...DECIDED_STATUSES]),
        })
        .run()
      return result.changes > 0
    },

    /**
     * Marks a pair the matching no longer produces. Kept, not deleted. Never
     * touches a decided pair, nor a row that changed after the run read it
     * (`seenUpdatedAt`): a decision made while the run worked stands.
     */
    supersede: (id: number, seenUpdatedAt: number, now: number): boolean =>
      executor
        .update(matches)
        .set({ status: 'superseded', updatedAt: nextStamp(now) })
        .where(and(eq(matches.id, id), eq(matches.updatedAt, seenUpdatedAt), inArray(matches.status, [...SUPERSEDABLE])))
        .run().changes > 0,

    /**
     * Puts a decided pair back in front of a person: a value the decision
     * rested on has changed. The decision itself stays. A pair decided again
     * after the run read it is left alone: that decision saw the new values.
     */
    flagRecheck: (id: number, seenUpdatedAt: number, now: number): boolean =>
      executor
        .update(matches)
        .set({ needsRecheck: true, updatedAt: nextStamp(now) })
        .where(and(eq(matches.id, id), eq(matches.updatedAt, seenUpdatedAt), inArray(matches.status, [...DECIDED_STATUSES]), eq(matches.needsRecheck, false)))
        .run().changes > 0,

    /**
     * Records a person's decision. `seenUpdatedAt` is the row's `updated_at`
     * as that person saw it: if a run or another decision changed the row
     * since, nothing is written and null is returned.
     */
    decide: (id: number, seenUpdatedAt: number, decision: Decision, now: number): Match | null =>
      executor
        .update(matches)
        .set({
          status: decision.status,
          matchType: decision.matchType,
          evidence: decision.evidence,
          reviewNote: decision.note,
          reviewedAt: now,
          needsRecheck: false,
          updatedAt: nextStamp(now),
        })
        .where(and(eq(matches.id, id), eq(matches.updatedAt, seenUpdatedAt), inArray(matches.status, [...DECIDABLE])))
        .returning()
        .get() ?? null,
  }
}

export type MatchRepository = ReturnType<typeof createMatchRepository>
