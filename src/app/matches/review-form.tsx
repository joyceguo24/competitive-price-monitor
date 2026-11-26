'use client'

import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { REVIEW_TYPES } from '@/core/match/types'
import type { MatchRow } from '@/db/queries/match-list'
import { IDLE_ACTION_STATE } from '../_pipeline/types'
import { reviewMatchAction } from './actions'
import { MATCH_TYPE_LABELS } from './labels'

const MAX_NOTE = 500
const FIELD = 'h-8 rounded-md border bg-background px-2 text-sm'

type ReviewFormProps = Readonly<{ match: Pick<MatchRow, 'id' | 'updatedAt' | 'basisKey' | 'matchType'>; pairName: string }>

/** Approve a pair as one of the three kinds of match, or reject it. The page reloads the list afterwards. */
export function ReviewForm({ match, pairName }: ReviewFormProps) {
  const [state, action, isPending] = useActionState(reviewMatchAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" aria-label={`Decide: ${pairName}`}>
      {/* Enter in a field submits a form through its first submit button. This one is disabled, so Enter decides nothing: a pair is approved or rejected only by its own button. */}
      <button type="submit" disabled hidden aria-hidden="true" tabIndex={-1} />
      <input type="hidden" name="matchId" value={match.id} />
      <input type="hidden" name="seenUpdatedAt" value={match.updatedAt} />
      <input type="hidden" name="seenBasis" value={match.basisKey} />
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        This pair is
        <select name="matchType" defaultValue={match.matchType === 'undetermined' ? '' : match.matchType} className={FIELD}>
          <option value="">Choose…</option>
          {REVIEW_TYPES.map((type) => (
            <option key={type} value={type}>
              {MATCH_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs text-muted-foreground">
        Note (optional)
        <input name="note" type="text" maxLength={MAX_NOTE} autoComplete="off" className={FIELD} />
      </label>
      <Button type="submit" name="decision" value="approve" size="sm" disabled={isPending}>
        Approve
      </Button>
      <Button type="submit" name="decision" value="reject" size="sm" variant="outline" disabled={isPending}>
        Reject
      </Button>
      {!state.ok && (
        <p role="alert" className="w-full text-sm text-destructive">
          {state.message}
        </p>
      )}
    </form>
  )
}
