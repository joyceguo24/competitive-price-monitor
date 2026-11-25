'use server'

import { refresh } from 'next/cache'
import { z } from 'zod'
import { writeTransaction } from '@/db/connection'
import { DbError } from '@/db/errors'
import { createCategoryRepository, MAX_PRIORITY } from '@/db/repositories/categories'
import { getWebDatabase } from '@/db/web-connection'
import type { ActionState } from '../_pipeline/types'

const categoryId = z.coerce.number().int().positive()
const activeSchema = z.object({ id: categoryId, isActive: z.enum(['true', 'false']) })
const prioritySchema = z.object({
  id: categoryId,
  priority: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/)
    .transform(Number)
    .pipe(z.number().int().min(0).max(MAX_PRIORITY)),
})

function refusal(error: unknown): ActionState {
  if (error instanceof DbError) return { ok: false, message: error.message }
  throw error
}

export async function setCategoryActiveAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = activeSchema.safeParse({ id: formData.get('id'), isActive: formData.get('isActive') })
  if (!parsed.success) return { ok: false, message: 'That change is not valid' }
  try {
    writeTransaction(getWebDatabase().db, (tx) =>
      createCategoryRepository(tx).setActive(parsed.data.id, parsed.data.isActive === 'true', Date.now()),
    )
  } catch (error) {
    return refusal(error)
  }
  refresh()
  return { ok: true, message: null }
}

export async function setCategoryPriorityAction(_previous: ActionState, formData: FormData): Promise<ActionState> {
  const parsed = prioritySchema.safeParse({ id: formData.get('id'), priority: formData.get('priority') })
  if (!parsed.success) return { ok: false, message: `Enter a whole number from 0 to ${MAX_PRIORITY}` }
  try {
    writeTransaction(getWebDatabase().db, (tx) =>
      createCategoryRepository(tx).setPriority(parsed.data.id, parsed.data.priority, Date.now()),
    )
  } catch (error) {
    return refusal(error)
  }
  refresh()
  return { ok: true, message: 'Saved' }
}
