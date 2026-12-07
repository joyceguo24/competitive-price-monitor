'use client'

import { Check, LoaderCircle, X } from 'lucide-react'
import { useActionState } from 'react'
import { Button } from '@/components/ui/button'
import { controlClass, Field, selectClass } from '@/components/ui/form-field'
import { REVIEW_TYPES } from '@/core/match/types'
import type { MatchRow } from '@/db/queries/match-list'
import { cn } from '@/lib/utils'
import { IDLE_ACTION_STATE } from '../_pipeline/types'
import { reviewMatchAction } from './actions'
import { MATCH_TYPE_LABELS } from './labels'

const MAX_NOTE = 500

type ReviewFormProps = Readonly<{ match: Pick<MatchRow, 'id' | 'updatedAt' | 'basisKey' | 'matchType'>; pairName: string }>

/** Approve a pair as one of the three kinds of match, or reject it. The page reloads the list afterwards. */
export function ReviewForm({ match, pairName }: ReviewFormProps) {
  const [state, action, isPending] = useActionState(reviewMatchAction, IDLE_ACTION_STATE)
  return (
    <form action={action} className="flex flex-wrap items-end gap-3" aria-label={`Decide: ${pairName}`} aria-busy={isPending || undefined}>
      {/* Enter in a field submits a form through its first submit button. This one is disabled, so Enter decides nothing: a pair is approved or rejected only by its own button. */}
      <button type="submit" disabled hidden aria-hidden="true" tabIndex={-1} />
      <input type="hidden" name="matchId" value={match.id} />
      <input type="hidden" name="seenUpdatedAt" value={match.updatedAt} />
      <input type="hidden" name="seenBasis" value={match.basisKey} />
      <Field label="This pair is" className="w-full sm:w-64">
        <select name="matchType" defaultValue={match.matchType === 'undetermined' ? '' : match.matchType} className={selectClass}>
          <option value="">Choose…</option>
          {REVIEW_TYPES.map((type) => (
            <option key={type} value={type}>
              {MATCH_TYPE_LABELS[type]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Note (optional)" className="min-w-48 flex-1">
        <input name="note" type="text" maxLength={MAX_NOTE} autoComplete="off" placeholder="Why, for the record…" className={controlClass} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" name="decision" value="approve" size="lg" disabled={isPending}>
          {isPending ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" data-icon="inline-start" /> : <Check aria-hidden="true" data-icon="inline-start" />}
          Approve
        </Button>
        <Button type="submit" name="decision" value="reject" size="lg" variant="outline" disabled={isPending}>
          <X aria-hidden="true" data-icon="inline-start" />
          Reject
        </Button>
      </div>
      {!state.ok && (
        <p role="alert" className={cn('w-full text-sm font-medium text-danger-text')}>
          {state.message}
        </p>
      )}
    </form>
  )
}
