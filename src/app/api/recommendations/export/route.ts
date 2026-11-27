import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { loadPricingRun } from '@/db/queries/pricing-run'
import { loadRecommendationExport } from '@/db/queries/recommendation-list'
import { apiFailure } from '@/lib/api-response'
import { describeError } from '@/lib/logger'
import { readDatabase } from '../../../_lib/web-data'
import { serverLog } from '../../../_lib/server-log'
import { exportFileName, recommendationsCsv } from '../../../recommendations/export-csv'

const HTTP_BAD_REQUEST = 400
const HTTP_NOT_FOUND = 404
/** The request is well formed; it is what it asks for that cannot be served. */
const HTTP_UNPROCESSABLE = 422
const HTTP_SERVER_ERROR = 500
const HTTP_UNAVAILABLE = 503

/** A row number from the address: digits only, never trusted as given. */
const idSchema = z
  .string()
  .regex(/^[1-9]\d{0,8}$/)
  .transform(Number)
const querySchema = z.object({ run: idSchema, strategy: idSchema })

type Exported = Readonly<{ kind: 'no_run' | 'no_strategy' | 'too_many' }> | Readonly<{ kind: 'file'; name: string; text: string }>

function exportOf(tx: Executor, runId: number, strategyId: number): Exported {
  const run = loadPricingRun(tx, runId)
  if (run === null) return { kind: 'no_run' }
  const strategy = run.strategies.find((figures) => figures.strategy_config_id === strategyId)
  if (strategy === undefined) return { kind: 'no_strategy' }
  const exported = loadRecommendationExport(tx, run.id, strategyId, DEFAULTS.dashboard.exportMaxRows)
  // A file that silently stops short would be taken for the whole list.
  if (exported.isCutShort) return { kind: 'too_many' }
  return { kind: 'file', name: exportFileName(run, strategy.name), text: recommendationsCsv(run, strategy.name, exported) }
}

const REFUSALS = {
  no_run: { error: 'That run has not been compared', status: HTTP_NOT_FOUND },
  no_strategy: { error: 'That run was not priced under that strategy', status: HTTP_NOT_FOUND },
  too_many: { error: 'That run has more recommendations than one file may hold', status: HTTP_UNPROCESSABLE },
} as const

/** The recommendations of a run under one strategy, as a CSV file to download. Read-only. */
export async function GET(request: NextRequest): Promise<Response> {
  const query = request.nextUrl.searchParams
  const parsed = querySchema.safeParse({ run: query.get('run'), strategy: query.get('strategy') })
  if (!parsed.success) return apiFailure('That run or strategy number is not valid', HTTP_BAD_REQUEST)
  try {
    const result = readDatabase((tx) => exportOf(tx, parsed.data.run, parsed.data.strategy))
    if (result === null) return apiFailure('The database is not set up', HTTP_UNAVAILABLE)
    if (result.kind !== 'file') return apiFailure(REFUSALS[result.kind].error, REFUSALS[result.kind].status)
    return new Response(result.text, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        // The name is made of letters, digits and dashes alone.
        'Content-Disposition': `attachment; filename="${result.name}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    serverLog.error('recommendations_export_failed', { error: describeError(error) })
    return apiFailure('The recommendations could not be exported', HTTP_SERVER_ERROR)
  }
}
