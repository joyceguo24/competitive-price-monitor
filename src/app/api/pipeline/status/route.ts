import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { apiFailure, apiSuccess } from '@/lib/api-response'
import { describeError } from '@/lib/logger'
import { serverLog } from '../../../_lib/server-log'
import { loadDashboardStatus } from '../../../_pipeline/load-status'

const HTTP_BAD_REQUEST = 400
const HTTP_NOT_FOUND = 404
const HTTP_SERVER_ERROR = 500
const HTTP_UNAVAILABLE = 503

const querySchema = z.object({
  category: z
    .string()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .optional(),
})

/** The pipeline page polls this while a run is in progress. Read-only. */
export async function GET(request: NextRequest): Promise<Response> {
  const parsed = querySchema.safeParse({ category: request.nextUrl.searchParams.get('category') ?? undefined })
  if (!parsed.success) return apiFailure('That category is not valid', HTTP_BAD_REQUEST)
  try {
    const result = loadDashboardStatus(parsed.data.category)
    if (result.kind === 'setup_needed') return apiFailure('The database is not set up', HTTP_UNAVAILABLE)
    if (result.kind === 'no_category') return apiFailure('That category does not exist', HTTP_NOT_FOUND)
    return apiSuccess(result.status)
  } catch (error) {
    serverLog.error('pipeline_status_failed', { error: describeError(error) })
    return apiFailure('The pipeline status could not be read', HTTP_SERVER_ERROR)
  }
}
