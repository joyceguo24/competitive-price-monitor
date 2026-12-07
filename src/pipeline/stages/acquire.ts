import type { SnapshotStore } from '@/acquire/snapshot-store'
import { SourceError, type SourceResponse } from '@/acquire/source'
import { checkStore } from '@/core/prices/price-fact'
import { profileIdOf } from '@/core/profiles/registry'
import type { CategoryProfileId } from '@/core/profiles/types'
import { availableCalls, startOfUtcMonth } from '@/core/sources/call-budget'
import { detailRequest, listingRequest, offsetOf, type StorePin, withOffset } from '@/core/sources/serpapi-request'
import { type Db, writeTransaction } from '@/db/connection'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createProductRepository } from '@/db/repositories/products'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { extractProduct } from '@/extract/homedepot/product'
import { extractSearchPage, type ListingPage } from '@/extract/homedepot/search'
import { describeError, type Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'
import { orderDetailCandidates } from './detail-plan'
import { expectedPageCount, type PagingLimits, searchKeyOf, typicalTotal } from './discovery'
import type { AcquireProvider, ConnectProvider } from './provider'

/**
 * Collects a retailer's raw responses for a run (design doc 5.3 to 5.5):
 * every page of each search, then the product call for items that never had
 * one. Each call is one fetch task. A task that is done is never called
 * again, so a job that takes over an interrupted run continues where it
 * stopped. Every response is archived before it is used.
 */

export type AcquireLimits = Readonly<{
  monthlyBudget: number
  hourlyLimit: number
  pageSize: number
  maxPagesPerQuery: number
  estimatedPagesPerQuery: number
  maxDetailCallsPerRun: number
  minDoneRatioBps: number
  maxFailedPagesInRow: number
  maxFailedDetailCallsInRow: number
  /** A job that has run this long makes no further call, so it ends by itself inside the worker's hard limit. */
  softJobLimitMs: number
  /** Tighter caps for a category of another profile than batteries (`DEFAULTS.serpApi.categoryLimits`). */
  categoryLimits?: Readonly<Partial<Record<CategoryProfileId, CategoryLimits>>>
}>

export type CategoryLimits = Readonly<{ maxPagesPerQuery: number; maxDetailCallsPerRun: number }>

export type AcquireDeps = Readonly<{
  db: Db
  snapshots: SnapshotStore
  connect: ConnectProvider
  limits: AcquireLimits
  now: () => number
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
  log: Logger
}>

const HOUR_MS = 60 * 60 * 1000
const MINUTE_MS = 60 * 1000
const BPS = 10_000
const HTTP_OK_FROM = 200
const HTTP_OK_TO = 299

/** What one job knows while it works. Only this object changes during a job. */
type Session = {
  callsLeft: number
  callsMade: number
  lastCallAt: number | null
  /** Every product seen in this run's listing pages, in the order first seen, with its listing title. */
  readonly seen: Map<string, string>
  /** Every total a search's pages reported, by the search without its page offset. */
  readonly totals: Map<string, readonly number[]>
  /** How many pages of a search have failed one after another. */
  readonly failedInRow: Map<string, number>
  /** Product calls wanted but left for a later run by the cap or the budget. */
  detailsDeferred: number
  /** How many product calls went unanswered since the last usable product response. */
  detailsFailedInRow: number
  /** When this job began, for its time limit. */
  readonly startedAt: number
  /** Set when the job stopped calling for lack of time: how long it had run, and what it was collecting. Null while it has time. */
  outOfTime: Readonly<{ afterMs: number; during: FetchTask['kind'] }> | null
}

type Work = Readonly<{
  deps: AcquireDeps
  context: StageContext
  retailer: Retailer
  provider: AcquireProvider
  store: StorePin & Readonly<{ storeId: string }>
  /** Page size and page cap. The retailer may ask for fewer pages than the default, never more. */
  paging: PagingLimits
  /** Product calls this run may make: the run's category may cap them below the retailer's limit. */
  maxDetailCallsPerRun: number
  runId: number
  session: Session
}>

type CallResult =
  | Readonly<{ kind: 'response'; response: SourceResponse }>
  /** The task was marked failed; the job carries on with the next one. `didNotAnswer`: a timeout, a dropped connection or a server error. */
  | Readonly<{ kind: 'task_failed'; didNotAnswer: boolean }>
  /** The job must end now with this result. */
  | Readonly<{ kind: 'stop'; result: StageResult }>

const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })
const tasksOf = (work: Work) => createFetchTaskRepository(work.deps.db).findByRun(work.runId, work.retailer.id)

/** Checks the stop conditions right before a write: once aborted, the job is no longer ours. */
const assertStillOurs = (work: Work): void => {
  if (work.context.signal.aborted) work.context.checkpoint()
}

function entryPointsFor(db: Db, retailerId: number, rootCategoryId: number): readonly string[] {
  const inRun = new Set(createCategoryRepository(db).findActiveSubtreeIds(rootCategoryId))
  return createRetailerCategoryRepository(db)
    .findByRetailer(retailerId)
    .filter((entry) => entry.isActive && inRun.has(entry.categoryId))
    .map((entry) => entry.entryUrl)
}

/** Adds the first page of every search the run needs. Returns how many searches there are. */
function seedListingTasks(work: Work, rootCategoryId: number): number {
  const entries = entryPointsFor(work.deps.db, work.retailer.id, rootCategoryId)
  writeTransaction(work.deps.db, (tx) => {
    const tasks = createFetchTaskRepository(tx)
    entries.forEach((entry) =>
      tasks.ensure({
        pipelineRunId: work.runId,
        retailerId: work.retailer.id,
        url: listingRequest(entry, work.store, 0, work.deps.limits.pageSize),
        kind: 'listing',
      }),
    )
  })
  return entries.length
}

/** How many results a search has, as far as its pages have said. */
const totalOf = (session: Session, search: string): number | null => typicalTotal(session.totals.get(search) ?? [])

const noteListing = (session: Session, url: string, page: ListingPage): void => {
  const search = searchKeyOf(url)
  session.failedInRow.set(search, 0)
  if (page.totalResults !== null) session.totals.set(search, [...(session.totals.get(search) ?? []), page.totalResults])
  page.items.forEach((item) => {
    if (!session.seen.has(item.externalId)) session.seen.set(item.externalId, item.title)
  })
}

/** After a restart: reads back the listing pages an earlier job already archived, without calling anything. */
function recallListings(work: Work): void {
  tasksOf(work)
    .filter((task) => task.kind === 'listing' && task.status === 'done' && task.snapshotId !== null)
    .forEach((task) => {
      const snapshot = task.snapshotId === null ? null : createSnapshotRepository(work.deps.db).findById(task.snapshotId)
      const page = snapshot === null ? null : extractSearchPage(work.deps.snapshots.read(snapshot))
      if (page !== null && page.ok) noteListing(work.session, task.url, page.value)
    })
}

/** How many calls this job may make: our own count, and the provider's when it can be asked. */
async function loadAllowance(work: Work): Promise<number | StageResult> {
  const { deps, retailer, provider } = work
  const now = deps.now()
  const tasks = createFetchTaskRepository(deps.db)
  const local = {
    monthlyBudget: deps.limits.monthlyBudget,
    usedThisMonth: tasks.countAnsweredSince(startOfUtcMonth(now)),
    hourlyLimit: deps.limits.hourlyLimit,
    usedThisHour: tasks.countAnsweredSince(now - HOUR_MS),
  }
  if (provider.fetchAllowance === null) return availableCalls(local, null)
  try {
    return availableCalls(local, await provider.fetchAllowance(work.context.signal))
  } catch (error) {
    if (work.context.signal.aborted) work.context.checkpoint()
    if (error instanceof SourceError && error.code === 'auth') return failed('auth_failed', 'The data API refused the key')
    if (error instanceof SourceError && error.code === 'host_not_allowed') return failed('host_not_allowed', error.message)
    // The account check is a second opinion. Without it, our own count still applies.
    deps.log.warn('allowance_check_failed', { retailer: retailer.slug, error: describeError(error) })
    return availableCalls(local, null)
  }
}

async function waitForTurn(work: Work): Promise<void> {
  const { session, provider, deps } = work
  const wait = session.lastCallAt === null ? 0 : session.lastCallAt + provider.minDelayMs - deps.now()
  if (wait <= 0) return
  try {
    await deps.sleep(wait, work.context.signal)
  } catch (error) {
    work.context.checkpoint()
    throw error
  }
}

/** What a failed call means for the job. Quota and key problems end it; anything else fails only the task. */
function onCallError(work: Work, task: FetchTask, error: unknown): CallResult {
  if (work.context.signal.aborted) work.context.checkpoint()
  if (!(error instanceof SourceError)) throw error
  const jobId = work.context.job.id
  // The provider answered, so the search may have been billed: it counts against the budget.
  const wasAnswered = error.httpStatus !== null && error.httpStatus >= HTTP_OK_FROM && error.httpStatus <= HTTP_OK_TO
  const answered = wasAnswered ? { fetchedAt: work.deps.now() } : {}
  const note = (status: 'failed' | 'pending') =>
    createFetchTaskRepository(work.deps.db).markNotDone(task.id, {
      jobId,
      status,
      outcomeCode: error.code,
      httpStatus: error.httpStatus,
      ...answered,
    })
  work.deps.log.warn('call_failed', { taskId: task.id, kind: task.kind, code: error.code, detail: error.message })
  if (error.code === 'quota' || error.code === 'rate_limited') {
    note('pending')
    return { kind: 'stop', result: { status: 'blocked', errorCode: 'budget_exhausted', errorDetail: error.message } }
  }
  if (error.code === 'auth' || error.code === 'host_not_allowed') {
    note('pending')
    const code = error.code === 'auth' ? 'auth_failed' : 'host_not_allowed'
    return { kind: 'stop', result: failed(code, error.message) }
  }
  note('failed')
  return { kind: 'task_failed', didNotAnswer: error.code === 'transient' }
}

/** One paced call for one task. */
async function call(work: Work, task: FetchTask): Promise<CallResult> {
  const { session } = work
  work.context.checkpoint()
  if (session.callsLeft <= 0) {
    const errorDetail = `The call budget ran out after ${session.callsMade} call(s) in this job`
    return { kind: 'stop', result: { status: 'blocked', errorCode: 'budget_exhausted', errorDetail } }
  }
  await waitForTurn(work)
  work.context.checkpoint()
  session.callsLeft -= 1
  session.callsMade += 1
  try {
    return { kind: 'response', response: await work.provider.source.fetch({ url: task.url }, work.context.signal) }
  } catch (error) {
    return onCallError(work, task, error)
  } finally {
    // Taken when the call ends, so the gap also follows the last of its retries.
    session.lastCallAt = work.deps.now()
  }
}

type Archive = Readonly<{ storeIdSeen: string | null; isUsable: boolean; outcomeCode: string | null; nextUrl: string | null }>

/** Archives the response and settles the task in one transaction. A response that cannot be used is still kept. */
function settle(work: Work, task: FetchTask, response: SourceResponse, archive: Archive): void {
  assertStillOurs(work)
  const capturedAt = work.deps.now()
  writeTransaction(work.deps.db, (tx) => {
    const snapshot = work.deps.snapshots.save(tx, {
      retailerId: work.retailer.id,
      retailerSlug: work.retailer.slug,
      kind: task.kind,
      url: task.url,
      body: response.body,
      storeIdSeen: archive.storeIdSeen,
      capturedAt,
      captureMode: 'api',
    })
    const tasks = createFetchTaskRepository(tx)
    const base = { jobId: work.context.job.id, snapshotId: snapshot.id, httpStatus: response.httpStatus }
    if (archive.isUsable) tasks.markDone(task.id, { ...base, fetchedAt: capturedAt })
    else tasks.markNotDone(task.id, { ...base, status: 'failed', outcomeCode: archive.outcomeCode ?? 'unusable', fetchedAt: capturedAt })
    if (archive.nextUrl !== null) {
      tasks.ensure({ pipelineRunId: work.runId, retailerId: work.retailer.id, url: archive.nextUrl, kind: 'listing' })
    }
  })
}

/** The following page of the same search, unless the search has ended or the page cap is reached. */
function nextPageUrl(work: Work, task: FetchTask, nextOffset: number | null): string | null {
  const { pageSize, maxPagesPerQuery } = work.paging
  const total = totalOf(work.session, searchKeyOf(task.url))
  if (nextOffset === null || nextOffset / pageSize >= maxPagesPerQuery) return null
  if (total !== null && nextOffset >= total) return null
  return withOffset(task.url, nextOffset)
}

/**
 * The page after one that gave no usable answer. Page offsets are plain
 * arithmetic, so the search can carry on, but only once an earlier page has
 * said how many results there are.
 */
function pageAfterUnusable(work: Work, task: FetchTask): string | null {
  const { session } = work
  const search = searchKeyOf(task.url)
  const failedInRow = (session.failedInRow.get(search) ?? 0) + 1
  session.failedInRow.set(search, failedInRow)
  // Several pages failing in a row means the provider is not answering: asking on only wastes calls.
  if (failedInRow >= work.deps.limits.maxFailedPagesInRow || totalOf(session, search) === null) return null
  return nextPageUrl(work, task, offsetOf(task.url) + work.paging.pageSize)
}

/** A search page whose call failed must not end the search: the page after it is still asked for. */
function continueAfterFailedPage(work: Work, task: FetchTask): void {
  const url = pageAfterUnusable(work, task)
  if (url === null) return
  assertStillOurs(work)
  createFetchTaskRepository(work.deps.db).ensure({ pipelineRunId: work.runId, retailerId: work.retailer.id, url, kind: 'listing' })
}

const wrongStore = (work: Work, seen: Readonly<{ id: string | null; name: string | null }>): StageResult =>
  failed(
    'wrong_store',
    `A response came back for store ${seen.id ?? 'unknown'} (${seen.name ?? 'no name'}), not store ${work.store.storeId}`,
  )

/**
 * A search that matched nothing. Past the first page that is simply the end:
 * the total a search reports can be a little more than it will hand out. On
 * the first page it is a search that found no products at all, which is a
 * failure of that search.
 */
function onNoResults(work: Work, task: FetchTask, response: SourceResponse): null {
  const isPastTheEnd = offsetOf(task.url) > 0
  const outcomeCode = isPastTheEnd ? null : 'no_results'
  settle(work, task, response, { storeIdSeen: null, isUsable: isPastTheEnd, outcomeCode, nextUrl: null })
  return null
}

/** Handles one listing response. Returns a result only when the job must end. */
function onListing(work: Work, task: FetchTask, response: SourceResponse): StageResult | null {
  const page = extractSearchPage(response.body)
  if (!page.ok) {
    // The page could not be read, but the next one may be fine.
    settle(work, task, response, { storeIdSeen: null, isUsable: false, outcomeCode: page.code, nextUrl: pageAfterUnusable(work, task) })
    return null
  }
  if (page.value.isNoResults) return onNoResults(work, task, response)
  const { store } = page.value
  if (checkStore({ id: work.store.storeId, name: null }, store) !== 'ok') {
    settle(work, task, response, { storeIdSeen: store.id, isUsable: false, outcomeCode: 'wrong_store', nextUrl: null })
    return wrongStore(work, store)
  }
  noteListing(work.session, task.url, page.value)
  // A page with no products at all is the end of the search, whatever total was reported.
  const isEmpty = page.value.items.length + page.value.rejected === 0
  const nextUrl = isEmpty ? null : nextPageUrl(work, task, page.value.nextOffset)
  settle(work, task, response, { storeIdSeen: store.id, isUsable: true, outcomeCode: null, nextUrl })
  return null
}

/** Handles one product response. Returns a result only when the job must end. */
function onDetail(work: Work, task: FetchTask, response: SourceResponse): StageResult | null {
  const detail = extractProduct(response.body)
  if (!detail.ok) {
    settle(work, task, response, { storeIdSeen: null, isUsable: false, outcomeCode: detail.code, nextUrl: null })
    return null
  }
  // The store that holds the stock may be a nearby one; that is judged when the run is parsed.
  const { store } = detail.value
  if (checkStore({ id: work.store.storeId, name: null }, store) !== 'ok') {
    settle(work, task, response, { storeIdSeen: store.id, isUsable: false, outcomeCode: 'wrong_store', nextUrl: null })
    return wrongStore(work, store)
  }
  settle(work, task, response, { storeIdSeen: store.id, isUsable: true, outcomeCode: null, nextUrl: null })
  // A product response that could be used: the provider is answering.
  work.session.detailsFailedInRow = 0
  return null
}

/**
 * A provider that answers, but slowly, could hold a job until the worker's
 * hard limit stops it and fails the run. So the job watches its own clock:
 * past the soft limit it makes no further call and ends with what it has.
 */
const isOutOfTime = (work: Work): boolean => work.deps.now() - work.session.startedAt >= work.deps.limits.softJobLimitMs

/** Records, once, that the job stopped calling for lack of time. */
const noteOutOfTime = (work: Work, during: FetchTask['kind']): void => {
  work.session.outOfTime ??= { afterMs: work.deps.now() - work.session.startedAt, during }
}

/**
 * Adds product calls for items that never had one, or whose listing title
 * changed, up to the run's cap. Compared products missing an attribute go first, then those with no known brand.
 */
function planDetails(work: Work): void {
  const { deps, retailer, session } = work
  const known = new Map(
    createProductRepository(deps.db)
      .findByExternalIds(retailer.id, [...session.seen.keys()])
      .map((product) => [product.externalId, product]),
  )
  // An earlier job of this run may have planned some already; they must not use up the room again.
  const planned = new Set(tasksOf(work).flatMap((task) => (task.kind === 'detail' ? [task.url] : [])))
  const wanted = [...session.seen].flatMap(([externalId, title]) => {
    const product = known.get(externalId) ?? null
    if (planned.has(detailRequest(externalId, work.store)) || product?.inScope === false) return []
    const isWanted = product === null || product.detailsFetchedAt === null || product.listingTitle !== title
    return isWanted ? [{ externalId, known: product }] : []
  })
  const candidates = orderDetailCandidates(wanted)
  const allowed = Math.max(0, Math.min(work.maxDetailCallsPerRun - planned.size, session.callsLeft))
  // A job that used up its time on the search plans none: every product call waits for a later run.
  const room = isOutOfTime(work) ? 0 : allowed
  if (room < Math.min(allowed, candidates.length)) noteOutOfTime(work, 'detail')
  session.detailsDeferred = Math.max(0, candidates.length - room)
  assertStillOurs(work)
  writeTransaction(deps.db, (tx) => {
    const tasks = createFetchTaskRepository(tx)
    candidates.slice(0, room).forEach(({ externalId, known: product }) =>
      tasks.ensure({
        pipelineRunId: work.runId,
        retailerId: retailer.id,
        url: detailRequest(externalId, work.store),
        kind: 'detail',
        productId: product?.id ?? null,
      }),
    )
  })
}

/**
 * Product calls stop for this job once several in a row went unanswered (a
 * timeout, a dropped connection, a server error) with no usable response
 * between them: each further call would only wait out its timeout. A refusal
 * for one product is not counted: the provider answered. The prices are
 * already in hand from the search pages.
 */
const hasGivenUpOnDetails = (work: Work): boolean => work.session.detailsFailedInRow >= work.deps.limits.maxFailedDetailCallsInRow

/** Works every pending task of one kind, including tasks added along the way. */
async function drain(work: Work, kind: FetchTask['kind']): Promise<StageResult | null> {
  const handle = kind === 'listing' ? onListing : onDetail
  for (;;) {
    const all = tasksOf(work)
    const task = all.find((candidate) => candidate.kind === kind && candidate.status === 'pending')
    work.context.reportProgress(all.filter((candidate) => candidate.status !== 'pending').length, all.length)
    if (task === undefined || (kind === 'detail' && hasGivenUpOnDetails(work))) return null
    if (isOutOfTime(work)) {
      noteOutOfTime(work, kind)
      return null
    }
    const outcome = await call(work, task)
    if (outcome.kind === 'stop') return outcome.result
    if (outcome.kind === 'task_failed') {
      if (kind === 'listing') continueAfterFailedPage(work, task)
      else if (outcome.didNotAnswer) work.session.detailsFailedInRow += 1
      continue
    }
    const ending = handle(work, task, outcome.response)
    if (ending !== null) return ending
  }
}

/** Search pages the run should have, from the totals reported; a search that reported none counts the pages it tried. */
function expectedListingPages(work: Work, listing: readonly FetchTask[]): number {
  const bySearch = Map.groupBy(listing, (task) => searchKeyOf(task.url))
  return [...bySearch].reduce((sum, [search, tasks]) => {
    const total = totalOf(work.session, search)
    return sum + (total === null ? tasks.length : expectedPageCount(total, work.paging))
  }, 0)
}

type PageTally = Readonly<{ pagesDone: number; pagesExpected: number; hasEnoughPages: boolean }>

/** Prices come from the search pages, so they are judged on their own, apart from the product calls. */
function tallyPages(work: Work, all: readonly FetchTask[]): PageTally {
  const listing = all.filter((task) => task.kind === 'listing')
  const pagesDone = listing.filter((task) => task.status === 'done').length
  const pagesExpected = expectedListingPages(work, listing)
  return { pagesDone, pagesExpected, hasEnoughPages: pagesDone * BPS >= pagesExpected * work.deps.limits.minDoneRatioBps }
}

/** What is missing from the run, in words. */
function describeGap(work: Work, all: readonly FetchTask[], pages: PageTally): string {
  const details = all.filter((task) => task.kind === 'detail')
  const left = details.filter((task) => task.status !== 'done').length
  const failedInRow = work.deps.limits.maxFailedDetailCallsInRow
  if (hasGivenUpOnDetails(work)) {
    return `Product calls were stopped after ${failedInRow} went unanswered one after another; ${left} of ${details.length} are left for a later run`
  }
  const { outOfTime, detailsDeferred } = work.session
  if (outOfTime !== null) {
    const ranFor = `because the job had run for ${Math.floor(outOfTime.afterMs / MINUTE_MS)} minutes`
    if (outOfTime.during === 'listing') return `The search was stopped ${ranFor}, with ${pages.pagesDone} of ${pages.pagesExpected} expected pages`
    return details.length > 0
      ? `Product calls were stopped ${ranFor}; ${left} of ${details.length} are left for a later run`
      : `No product call was made ${ranFor}; ${detailsDeferred} are left for a later run`
  }
  const doneCount = all.filter((task) => task.status === 'done').length
  if (doneCount === all.length) return `The search ended after ${pages.pagesDone} of ${pages.pagesExpected} expected pages`
  return `${all.length - doneCount} of ${all.length} calls did not succeed`
}

function conclude(work: Work): StageResult {
  const all = tasksOf(work)
  if (all.length === 0) return failed('nothing_to_collect', 'This retailer has no active search for the category')
  const done = all.filter((task) => task.status === 'done')
  const pages = tallyPages(work, all)
  const { pagesDone, pagesExpected, hasEnoughPages } = pages
  const stats = {
    calls: work.session.callsMade,
    tasks: all.length,
    tasks_done: done.length,
    listing_pages: pagesDone,
    listing_pages_expected: pagesExpected,
    product_calls: done.length - pagesDone,
    product_calls_deferred: work.session.detailsDeferred,
    products_seen: work.session.seen.size,
  }
  const ranOutOfTime = work.session.outOfTime !== null && !hasGivenUpOnDetails(work)
  if (done.length === all.length && hasEnoughPages && !ranOutOfTime) return { status: 'succeeded', stats }
  const errorDetail = describeGap(work, all, pages)
  // The prices come from the search pages. With those in hand the run goes on,
  // whatever became of the product calls: a product that got none is tried
  // again in a later run. Without them the run cannot be used.
  return hasEnoughPages
    ? { status: 'partial', stats, errorCode: ranOutOfTime ? 'out_of_time' : 'calls_failed', errorDetail }
    : { status: 'blocked', stats, errorCode: ranOutOfTime ? 'out_of_time' : 'incomplete', errorDetail }
}

async function collect(work: Work, rootCategoryId: number): Promise<StageResult> {
  const searches = seedListingTasks(work, rootCategoryId)
  recallListings(work)
  const allowance = await loadAllowance(work)
  if (typeof allowance !== 'number') return allowance
  work.session.callsLeft = allowance
  const pendingNow = tasksOf(work).filter((task) => task.status === 'pending').length
  const listingDone = tasksOf(work).filter((task) => task.kind === 'listing' && task.status === 'done').length
  const pagesPerSearch = Math.min(work.deps.limits.estimatedPagesPerQuery, work.paging.maxPagesPerQuery)
  const estimate = Math.max(pendingNow, searches * pagesPerSearch - listingDone)
  if (pendingNow > 0 && allowance < estimate) {
    const errorDetail = `About ${estimate} call(s) are needed and ${allowance} are left`
    return { status: 'blocked', errorCode: 'budget_exhausted', errorDetail }
  }
  const afterListings = await drain(work, 'listing')
  if (afterListings !== null) return afterListings
  // Without the search pages the run cannot be used, so no product call is spent on it.
  if (!tallyPages(work, tasksOf(work)).hasEnoughPages) return conclude(work)
  planDetails(work)
  return (await drain(work, 'detail')) ?? conclude(work)
}

export function createAcquireStage(deps: AcquireDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    // A hand-entered file is imported, not fetched (P0.4).
    if (retailer.acquireMode !== 'api') return { status: 'succeeded', stats: { tasks: 0 } }
    if (retailer.storeId === null) return failed('no_store', `${retailer.name} has no store set`)
    const provider = deps.connect(retailer)
    if (provider === null) return failed('missing_api_key', 'SERPAPI_KEY is not set, so nothing can be collected')
    const session: Session = {
      callsLeft: 0,
      callsMade: 0,
      // An earlier job may have called moments ago: the pace holds across jobs.
      lastCallAt: createFetchTaskRepository(deps.db).lastAnsweredAt(),
      seen: new Map(),
      totals: new Map(),
      failedInRow: new Map(),
      detailsDeferred: 0,
      detailsFailedInRow: 0,
      startedAt: deps.now(),
      outOfTime: null,
    }
    const store = { storeId: retailer.storeId, zip: retailer.storeZip }
    const profile = profileIdOf(createCategoryRepository(deps.db).findById(run.categoryId)?.matchingProfile ?? null)
    const caps = profile === 'batteries' ? undefined : deps.limits.categoryLimits?.[profile]
    const paging = {
      pageSize: deps.limits.pageSize,
      maxPagesPerQuery: Math.min(deps.limits.maxPagesPerQuery, retailer.pacing?.max_pages_per_query ?? deps.limits.maxPagesPerQuery, caps?.maxPagesPerQuery ?? deps.limits.maxPagesPerQuery),
    }
    const maxDetailCallsPerRun = Math.min(deps.limits.maxDetailCallsPerRun, caps?.maxDetailCallsPerRun ?? deps.limits.maxDetailCallsPerRun)
    return collect({ deps, context, retailer, provider, store, paging, maxDetailCallsPerRun, runId: run.id, session }, run.categoryId)
  }
}
