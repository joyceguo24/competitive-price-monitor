'use server'

import { refresh } from 'next/cache'
import { DbError } from '@/db/errors'
import { reviewMatch, reviewSchema } from '@/db/match-review'
import { getWebDatabase } from '@/db/web-connection'
import type { ActionState } from '../_pipeline/types'

/** A blank choice in the form means "as it stands". */
const blankToUndefined = (value: FormDataEntryValue | null): FormDataEntryValue | undefined => (value === null || value === '' ? undefined : value)

/**
 * Records a person's approve or reject on one pair. An expected refusal (the
 * pair changed since the page was loaded, no type was chosen) becomes a
 * message beside the form; anything else reaches the error boundary.
 */
export async function reviewMatchAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = reviewSchema.safeParse({
    matchId: formData.get('matchId'),
    seenUpdatedAt: formData.get('seenUpdatedAt'),
    seenBasis: formData.get('seenBasis'),
    decision: formData.get('decision'),
    matchType: blankToUndefined(formData.get('matchType')),
    note: formData.get('note'),
  })
  if (!parsed.success) return { ok: false, message: 'That decision is not valid. Reload the page and try again' }
  try {
    reviewMatch(getWebDatabase().db, parsed.data, Date.now())
  } catch (error) {
    if (!(error instanceof DbError)) throw error
    // The page was showing something out of date: show what is stored now.
    refresh()
    return { ok: false, message: error.message }
  }
  refresh()
  return { ok: true, message: null }
}
