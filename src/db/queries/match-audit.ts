import { inArray } from 'drizzle-orm'
import { scoreAudit, type AuditScore } from '@/core/match/golden'
import type { Executor } from '../connection'
import { matchEvidenceSchema, readJsonColumn } from '../json-columns'
import { DECIDED_STATUSES } from '../repositories/matches'
import { matches } from '../schema'

/**
 * How often a person agreed with pairs the matching accepted on its own
 * (design doc 7.6): of the pairs accepted as the same item, or as another
 * pack size, that a person has since approved or rejected, the share they
 * approved as that same type.
 */
export type MatchAudit = Readonly<{ exact: AuditScore; equivalent: AuditScore }>

export function loadMatchAudit(executor: Executor): MatchAudit {
  const decisions = executor
    .select()
    .from(matches)
    .where(inArray(matches.status, [...DECIDED_STATUSES]))
    .all()
    .flatMap((match) => {
      const was = readJsonColumn(matchEvidenceSchema, match.evidence)?.decided_on?.was
      return was?.status === 'auto_accepted' ? [{ acceptedAs: was.match_type, decidedAs: match.status === 'approved' ? match.matchType : null }] : []
    })
  return { exact: scoreAudit(decisions, 'exact'), equivalent: scoreAudit(decisions, 'equivalent') }
}
