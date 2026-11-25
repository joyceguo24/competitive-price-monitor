import 'server-only'
import { DEFAULTS } from '@/config/defaults'
import { findDefaultCategorySlug, loadPipelineStatus } from '@/db/queries/pipeline-status'
import { findLiveWorker } from '@/db/worker-lease'
import { readDatabase } from '../_lib/web-data'
import type { DashboardStatus } from './types'

export type DashboardStatusResult =
  | Readonly<{ kind: 'ok'; status: DashboardStatus }>
  | Readonly<{ kind: 'setup_needed' }>
  | Readonly<{ kind: 'no_category' }>

/** Reads the pipeline status for a category, or for the default one when none is named. */
export function loadDashboardStatus(categorySlug?: string): DashboardStatusResult {
  const status = readDatabase((db) => {
    const slug = categorySlug ?? findDefaultCategorySlug(db)
    if (slug === null) return 'no_category' as const
    const now = Date.now()
    const pipeline = loadPipelineStatus(db, slug, now, DEFAULTS.dashboard.runHistoryLimit)
    if (pipeline === null) return 'no_category' as const
    return { ...pipeline, workerRunning: findLiveWorker(db, now) !== null }
  })
  if (status === null) return { kind: 'setup_needed' }
  if (status === 'no_category') return { kind: 'no_category' }
  return { kind: 'ok', status }
}
