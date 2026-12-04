import { DEFAULTS } from '@/config/defaults'
import type { Executor } from '@/db/connection'
import { findDefaultCategorySlug, loadPipelineStatus } from '@/db/queries/pipeline-status'
import { listRootCategories } from '@/db/queries/root-categories'
import { findLiveWorker } from '@/db/worker-lease'
import { type CategoryScope, scopeAt, scopeOf } from '../_categories/category-param'
import type { DashboardStatus } from './types'

/** What the Pipeline page and its polling endpoint read, from one snapshot of the database. */

/** One category's status, with whether a worker is there to do its jobs; null for a category that does not exist. */
export function readDashboardStatus(db: Executor, slug: string, now: number): DashboardStatus | null {
  const pipeline = loadPipelineStatus(db, slug, now, DEFAULTS.dashboard.runHistoryLimit)
  return pipeline === null ? null : { ...pipeline, workerRunning: findLiveWorker(db, now) !== null }
}

export type PipelinePage = Readonly<{ status: DashboardStatus; scope: CategoryScope }>

/**
 * The status of the category the address names, or of the default one, and
 * the categories the switcher offers. With every top-level category switched
 * off none is on offer, and the first is shown all the same, so the page can
 * say it is switched off. Null when there is no category at all.
 */
export function readPipelinePage(db: Executor, requested: string | undefined, now: number): PipelinePage | null {
  const offered = scopeOf(listRootCategories(db), requested)
  const slug = offered.current?.slug ?? findDefaultCategorySlug(db)
  const status = slug === null ? null : readDashboardStatus(db, slug, now)
  return status === null ? null : { status, scope: scopeAt(offered, status.category.id) }
}
