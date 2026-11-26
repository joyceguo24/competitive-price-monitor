'use server'

import { refresh } from 'next/cache'
import { DEFAULTS } from '@/config/defaults'
import { DbError } from '@/db/errors'
import { drawGoldenSample, goldenLabelsSchema, saveGoldenLabels } from '@/db/golden-set'
import { getWebDatabase } from '@/db/web-connection'
import type { ActionState } from '../../_pipeline/types'
import { CHOICE_FIELD_PREFIX } from './fields'

/** Runs a write, turning an expected refusal into a message beside the form. Anything else reaches the error boundary. */
function attempt(write: () => void): ActionState {
  try {
    write()
  } catch (error) {
    if (!(error instanceof DbError)) throw error
    refresh()
    return { ok: false, message: error.message }
  }
  refresh()
  return { ok: true, message: null }
}

/** Draws the products to label. Doing it again changes nothing once a sample exists. */
export async function drawGoldenSampleAction(): Promise<ActionState> {
  return attempt(() => void drawGoldenSample(getWebDatabase().db, { count: DEFAULTS.golden.sampleSize, seed: DEFAULTS.golden.seed }, Date.now()))
}

/** Stores the answer chosen for every candidate shown for one product of ours, "neither" included. */
export async function saveGoldenLabelsAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const labels = [...formData.entries()].flatMap(([name, value]) => (name.startsWith(CHOICE_FIELD_PREFIX) ? [{ targetProductId: name.slice(CHOICE_FIELD_PREFIX.length), choice: value }] : []))
  const parsed = goldenLabelsSchema.safeParse({ sourceProductId: formData.get('sourceProductId'), labels })
  if (!parsed.success) return { ok: false, message: 'Those labels are not valid. Reload the page and try again' }
  return attempt(() => saveGoldenLabels(getWebDatabase().db, parsed.data, Date.now()))
}
