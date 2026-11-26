import { basisKeyOf, decisionBasisOf } from '@/core/match/outcome'
import { evidenceOf } from '@/core/match/rules'
import { REVIEW_TYPES } from '@/core/match/types'
import { z } from 'zod'
import { type Db, writeTransaction } from './connection'
import { DbError } from './errors'
import { matchEvidenceSchema, parseJsonColumn, serializeJsonColumn } from './json-columns'
import { toMatchCandidate } from './match-candidate'
import { createMatchRepository, isDecided, type Match } from './repositories/matches'
import { createProductRepository } from './repositories/products'

/**
 * A person's decision on a pair (design doc 7.5): approve it as it stands,
 * approve it as another type, or reject it. The decision is stored with the
 * values it rested on (each product's brand, size, chemistry, pack count and
 * line as they are now), so a later run can tell when one of them has changed
 * and put the pair back in the queue.
 */

const MAX_NOTE = 500

export const reviewSchema = z.object({
  matchId: z.coerce.number().int().positive(),
  /** The row's `updated_at` as the reviewer saw it. */
  seenUpdatedAt: z.coerce.number().int().nonnegative(),
  /** Both products' brand, size, chemistry, pack count and line as the reviewer saw them (`basisKeyOf`). */
  seenBasis: z.string().regex(/^[0-9a-f]{64}$/),
  decision: z.enum(['approve', 'reject']),
  /** Approve as this type. Left out, the stored type stands. */
  matchType: z.enum(REVIEW_TYPES).optional(),
  note: z
    .string()
    .trim()
    .max(MAX_NOTE)
    .transform((text) => (text === '' ? null : text))
    .nullable()
    .default(null),
})
export type ReviewInput = z.infer<typeof reviewSchema>

const OUT_OF_DATE = 'This match or one of its products changed after the page was loaded. Look at it again before deciding'

function typeFor(match: Match, input: ReviewInput): Match['matchType'] {
  if (input.decision === 'reject') return match.matchType
  const matchType = input.matchType ?? match.matchType
  if (matchType === 'undetermined') throw new DbError('invalid_input', 'Choose what kind of match this is before approving it')
  return matchType
}

export function reviewMatch(db: Db, input: ReviewInput, now: number): Match {
  return writeTransaction(db, (tx) => {
    const repository = createMatchRepository(tx)
    const products = createProductRepository(tx)
    const match = repository.findById(input.matchId)
    if (match === null) throw new DbError('not_found', 'There is no match with that number')
    if (match.updatedAt !== input.seenUpdatedAt) throw new DbError('out_of_date', OUT_OF_DATE)
    if (match.status === 'superseded') throw new DbError('invalid_input', 'The matching no longer pairs these two products, so there is nothing to decide')
    const [source, target] = [products.findById(match.sourceProductId), products.findById(match.targetProductId)]
    if (source === null || target === null) throw new DbError('not_found', 'A product of this match no longer exists')
    const evidence = parseJsonColumn(matchEvidenceSchema, match.evidence, 'matches.evidence')
    const [ours, theirs] = [evidenceOf(toMatchCandidate(source)), evidenceOf(toMatchCandidate(target))]
    // The decision is recorded against the values as they are now, so they must be the ones the reviewer was shown.
    if (basisKeyOf(ours, theirs) !== input.seenBasis) throw new DbError('out_of_date', OUT_OF_DATE)
    // A second decision on the same pair keeps what the pair was before the first one.
    const was = isDecided(match) && evidence.decided_on !== null ? evidence.decided_on.was : { status: match.status, match_type: match.matchType }
    const decidedOn = { source: decisionBasisOf(ours), target: decisionBasisOf(theirs), was }
    const decided = repository.decide(
      match.id,
      input.seenUpdatedAt,
      {
        status: input.decision === 'approve' ? 'approved' : 'rejected',
        matchType: typeFor(match, input),
        evidence: serializeJsonColumn(matchEvidenceSchema, { ...evidence, decided_on: decidedOn }, 'matches.evidence'),
        note: input.note,
      },
      now,
    )
    if (decided === null) throw new DbError('out_of_date', OUT_OF_DATE)
    return decided
  })
}
