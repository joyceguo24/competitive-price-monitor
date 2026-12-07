import { asc, isNull } from 'drizzle-orm'
import { buildRunPlan } from '@/core/runs/plan'
import { ACTIVE_RUN_STATUSES, type RunStatus, type StepView, summarizeStepper } from '@/core/runs/stepper'
import type { Executor } from '../connection'
import { type Category, createCategoryRepository } from '../repositories/categories'
import { createJobRepository } from '../repositories/jobs'
import { createPipelineRunRepository, type PipelineRun } from '../repositories/pipeline-runs'
import { createRetailerCategoryRepository } from '../repositories/retailer-categories'
import { createRetailerRepository, type Retailer } from '../repositories/retailers'
import { categories } from '../schema'

/**
 * Everything the pipeline page shows, read in one place. Both the page and
 * its polling endpoint use this, so they can never disagree.
 */

export type RunSummary = Readonly<{
  id: number
  status: RunStatus
  trigger: PipelineRun['trigger']
  startedAt: number
  finishedAt: number | null
}>

/** The "Categories" step of the stepper: configuration, not a job. */
export type SetupCheck = Readonly<{ isReady: boolean; issues: readonly string[] }>

/** Where a retailer's prices come from, as the Pipeline page says it. */
export type PriceSource = Readonly<{ name: string; role: Retailer['role']; acquireMode: Retailer['acquireMode']; storeId: string | null }>

export type PipelineStatus = Readonly<{
  category: Readonly<{ id: number; slug: string; name: string; isActive: boolean }>
  /** The retailers a run collects from, ours first. */
  sources: readonly PriceSource[]
  setup: SetupCheck
  /** The latest run, or null before the first one. */
  run: RunSummary | null
  steps: readonly StepView[]
  /** True while the latest run still has work to do, which is when the page polls. */
  isActive: boolean
  /** True while a cancel is waiting for the worker to end the job in hand. */
  isCancelling: boolean
  history: readonly RunSummary[]
  /** Server time of this reading, epoch milliseconds. */
  asOf: number
}>

const toSummary = (run: PipelineRun): RunSummary => ({
  id: run.id,
  status: run.status,
  trigger: run.trigger,
  startedAt: run.startedAt,
  finishedAt: run.finishedAt,
})

/**
 * The run-level category shown by default: the first top-level one switched
 * on, by priority then id, as the pages' category switcher orders them. With
 * every one switched off it is the first all the same, so the page can say so.
 */
export function findDefaultCategorySlug(executor: Executor): string | null {
  const roots = executor
    .select({ slug: categories.slug, isActive: categories.isActive })
    .from(categories)
    .where(isNull(categories.parentId))
    .orderBy(asc(categories.priority), asc(categories.id))
    .all()
  return (roots.find((root) => root.isActive) ?? roots[0])?.slug ?? null
}

function collectSubtreeIds(executor: Executor, root: Category): ReadonlySet<number> {
  const categories = createCategoryRepository(executor)
  const visit = (id: number, seen: ReadonlySet<number>): ReadonlySet<number> =>
    seen.has(id)
      ? seen
      : categories
          .findChildren(id)
          .reduce<ReadonlySet<number>>((known, child) => visit(child.id, known), new Set([...seen, id]))
  return visit(root.id, new Set<number>())
}

function checkSetup(executor: Executor, category: Category): SetupCheck {
  const retailers = createRetailerRepository(executor)
    .findAll()
    .filter((retailer) => retailer.isActive)
  const entries = createRetailerCategoryRepository(executor)
  const subtree = collectSubtreeIds(executor, category)
  const issues = [
    ...(category.isActive ? [] : [`${category.name} is switched off`]),
    ...(retailers.length === 0 ? ['No retailer is switched on'] : []),
    ...retailers.flatMap((retailer) => {
      const hasEntry = entries
        .findByRetailer(retailer.id)
        .some((entry) => entry.isActive && subtree.has(entry.categoryId))
      return [
        // A site read directly gives its own online price: it has no store to set.
        ...(retailer.storeId === null && retailer.acquireMode !== 'direct' ? [`${retailer.name} has no store set`] : []),
        ...(hasEntry ? [] : [`${retailer.name} has no entry point for ${category.name}`]),
      ]
    }),
  ]
  return { isReady: issues.length === 0, issues }
}

export function loadPipelineStatus(
  executor: Executor,
  categorySlug: string,
  now: number,
  historyLimit: number,
): PipelineStatus | null {
  const category = createCategoryRepository(executor).findBySlug(categorySlug)
  if (category === null) return null
  const history = createPipelineRunRepository(executor).findRecentByCategory(category.id, historyLimit)
  const latest = history[0] ?? null
  const retailers = createRetailerRepository(executor)
    .findAll()
    .filter((retailer) => retailer.isActive)
  const jobs = latest === null ? [] : createJobRepository(executor).findByRun(latest.id)
  const isActive = latest !== null && ACTIVE_RUN_STATUSES.includes(latest.status)
  const steps = summarizeStepper({
    // Before the first run, show the plan a run would follow.
    plan: latest?.config.plan ?? buildRunPlan(retailers),
    jobs,
    runStatus: latest?.status ?? 'running',
    now,
  })
  return {
    category: { id: category.id, slug: category.slug, name: category.name, isActive: category.isActive },
    sources: retailers
      .toSorted((left, right) => Number(left.role !== 'self') - Number(right.role !== 'self') || left.id - right.id)
      .map((retailer) => ({ name: retailer.name, role: retailer.role, acquireMode: retailer.acquireMode, storeId: retailer.storeId })),
    setup: checkSetup(executor, category),
    run: latest === null ? null : toSummary(latest),
    steps,
    isActive,
    isCancelling: isActive && jobs.some((job) => job.cancelRequested),
    history: history.map(toSummary),
    asOf: now,
  }
}
