import 'server-only'
import { findDefaultCategorySlug } from '@/db/queries/pipeline-status'
import { readDatabase } from '../_lib/web-data'
import { type PipelinePage, readDashboardStatus, readPipelinePage } from './pipeline-page'
import type { DashboardStatus } from './types'

export type DashboardStatusResult =
  | Readonly<{ kind: 'ok'; status: DashboardStatus }>
  | Readonly<{ kind: 'setup_needed' }>
  | Readonly<{ kind: 'no_category' }>

/** The Pipeline page's reading: the status of one category, and the categories its switcher offers. */
export type PipelinePageResult = (Readonly<{ kind: 'ok' }> & PipelinePage) | Readonly<{ kind: 'setup_needed' }> | Readonly<{ kind: 'no_category' }>

const NO_CATEGORY = 'no_category'

/** Reads the pipeline status for a category, or for the default one when none is named. The polling endpoint's reading. */
export function loadDashboardStatus(categorySlug?: string): DashboardStatusResult {
  const status = readDatabase((db) => {
    const slug = categorySlug ?? findDefaultCategorySlug(db)
    return (slug === null ? null : readDashboardStatus(db, slug, Date.now())) ?? NO_CATEGORY
  })
  if (status === null) return { kind: 'setup_needed' }
  if (status === NO_CATEGORY) return { kind: 'no_category' }
  return { kind: 'ok', status }
}

/** The Pipeline page's reading of the category the address names, or of the default one. */
export function loadPipelinePage(requested: string | undefined): PipelinePageResult {
  const page = readDatabase((db) => readPipelinePage(db, requested, Date.now()) ?? NO_CATEGORY)
  if (page === null) return { kind: 'setup_needed' }
  if (page === NO_CATEGORY) return { kind: 'no_category' }
  return { kind: 'ok', ...page }
}
