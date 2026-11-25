import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { loadRunActivity } from '@/db/queries/run-detail'
import { apiFailure, apiSuccess } from '@/lib/api-response'
import { describeError } from '@/lib/logger'
import { readDatabase } from '../../../../_lib/web-data'
import { serverLog } from '../../../../_lib/server-log'

const HTTP_BAD_REQUEST = 400
const HTTP_NOT_FOUND = 404
const HTTP_SERVER_ERROR = 500
const HTTP_UNAVAILABLE = 503

/** A run number from the address: digits only, never trusted as given. */
const runIdSchema = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number)

type RunRoute = Readonly<{ params: Promise<{ runId: string }> }>

/** A run's open page asks this whether any of its jobs changed since the page was rendered. Read-only. */
export async function GET(_request: NextRequest, { params }: RunRoute): Promise<Response> {
  const runId = runIdSchema.safeParse((await params).runId)
  if (!runId.success) return apiFailure('That run number is not valid', HTTP_BAD_REQUEST)
  try {
    const result = readDatabase((tx) => ({ activity: loadRunActivity(tx, runId.data) }))
    if (result === null) return apiFailure('The database is not set up', HTTP_UNAVAILABLE)
    if (result.activity === null) return apiFailure('That run does not exist', HTTP_NOT_FOUND)
    return apiSuccess(result.activity)
  } catch (error) {
    serverLog.error('run_activity_failed', { error: describeError(error) })
    return apiFailure('The run could not be read', HTTP_SERVER_ERROR)
  }
}
