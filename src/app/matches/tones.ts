import type { BadgeTone } from '@/components/ui/badge'
import type { MatchRow } from '@/db/queries/match-list'

/** The colour of a pair's state. The state's name is always written beside it. */
export const MATCH_STATUS_TONES: Readonly<Record<MatchRow['status'], BadgeTone>> = {
  approved: 'success',
  rejected: 'danger',
  needs_review: 'warning',
  auto_accepted: 'info',
  auto_rejected: 'neutral',
  superseded: 'neutral',
}

const TYPE_TONES: Readonly<Record<MatchRow['matchType'], BadgeTone>> = {
  exact: 'accent',
  equivalent: 'info',
  comparable: 'neutral',
  undetermined: 'warning',
}

/** The colour of the kind of match: how close the two products are. */
export const matchTypeTone = (type: MatchRow['matchType']): BadgeTone => TYPE_TONES[type]
