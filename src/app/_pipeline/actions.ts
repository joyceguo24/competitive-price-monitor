'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { DbError } from '@/db/errors'
import { cancelRun, startRun } from '@/db/run-control'
import { getWebDatabase } from '@/db/web-connection'
import { categorySlugSchema } from '../_categories/category-param'
import type { ActionState } from './types'

const startSchema = z.object({ category: categorySlugSchema })
const cancelSchema = z.object({ runId: z.coerce.number().int().positive() })

/**
 * Turns an expected refusal into a message for the page; anything else
 * reaches the error boundary. A refusal usually means the page was showing
 * something out of date (a run started elsewhere), so it is refreshed too.
 */
function refusal(error: unknown): ActionState {
  if (!(error instanceof DbError)) throw error
  refresh()
  return { ok: false, message: error.message }
}

export async function startRunAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = startSchema.safeParse({ category: formData.get('category') })
  if (!parsed.success) return { ok: false, message: 'That category is not valid' }
  try {
    startRun(getWebDatabase().db, parsed.data.category, Date.now())
  } catch (error) {
    return refusal(error)
  }
  refresh()
  return { ok: true, message: null }
}

export async function cancelRunAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = cancelSchema.safeParse({ runId: formData.get('runId') })
  if (!parsed.success) return { ok: false, message: 'That run is not valid' }
  try {
    cancelRun(getWebDatabase().db, parsed.data.runId, Date.now())
  } catch (error) {
    return refusal(error)
  }
  refresh()
  return { ok: true, message: null }
}
