import type { DirectResponse, DirectSource } from '@/acquire/direct-source'
import type { ArchiveExtension, SnapshotStore } from '@/acquire/snapshot-store'
import { SourceError } from '@/acquire/source'
import { categoryProfile, profileIdOf } from '@/core/profiles/registry'
import type { ProfileId } from '@/core/profiles/types'
import { type CatalogPage, catalogPageOf, isBatteryPage } from '@/core/sources/fleetfarm-catalog'
import { isPathAllowed, parseRobots, type RobotsRules } from '@/core/sources/robots'
import { type Db, writeTransaction } from '@/db/connection'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createFetchTaskRepository, type FetchTask } from '@/db/repositories/fetch-tasks'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { createProductRepository } from '@/db/repositories/products'
import { createRetailerCategoryRepository } from '@/db/repositories/retailer-categories'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { createSnapshotRepository } from '@/db/repositories/snapshots'
import { extractSitemap } from '@/extract/fleetfarm/sitemap'
import type { Logger } from '@/lib/logger'
import type { StageContext, StageHandler, StageResult } from '../stage'

/**
 * Collects a retailer's own product pages for a run (decision 21): its
 * robots.txt first, then its sitemap, which is read again only once a week,
 * then each battery page the sitemap lists. One request at a time, at a set
 * pace, under the tool's own name. A refusal stops the job at once; nothing
 * is retried around it, and the retailer is left alone for a day. Every
 * answer is archived before it is used, and a task that is done is never
 * asked for again, so a job that takes over an interrupted run continues
 * where it stopped.
 */

export type DirectLimits = Readonly<{
  minDelayMs: number
  /** The longest pause robots.txt may ask for between requests. A file that asks for more stops the job: its wish cannot be kept. */
  maxCrawlDelayMs: number
  maxProductPagesPerRun: number
  maxSitemapFiles: number
  discoveryMaxAgeMs: number
  softJobLimitMs: number
  maxFailedInRow: number
  blockForMs: number
}>

export type DirectProvider = Readonly<{ source: DirectSource; minDelayMs: number }>

/** Returns the source that reads the retailer's site: live, or saved pages in replay mode. */
export type ConnectDirect = (retailer: Retailer) => DirectProvider

export type DirectAcquireDeps = Readonly<{
  db: Db
  snapshots: SnapshotStore
  connect: ConnectDirect
  limits: DirectLimits
  /** The name robots.txt groups are matched against. */
  robotsAgentToken: string
  now: () => number
  sleep: (ms: number, signal: AbortSignal) => Promise<void>
  log: Logger
}>

const MINUTE_MS = 60 * 1000
const ROBOTS_PATH = '/robots.txt'
/** What a sitemap file that does not exist lists: nothing. */
const EMPTY_SITEMAP = '<urlset></urlset>'

/** What one job knows while it works. Only this object changes during a job. */
type Session = {
  lastCallAt: number | null
  requests: number
  failedInRow: number
  readonly startedAt: number
  outOfTime: boolean
  /** The gap kept between requests: the retailer's pace, or the crawl delay robots.txt asks for when that is longer. */
  paceMs: number
  /** The rules of robots.txt, once read: a redirect is followed only where they allow. */
  robots: RobotsRules | null
}

type Work = Readonly<{
  deps: DirectAcquireDeps
  context: StageContext
  retailer: Retailer
  provider: DirectProvider
  runId: number
  /** The sitemap index, from the retailer's entry for the run's category. */
  entryUrl: string
  host: string
  /** Which of the sitemap's product pages are the run's category's, by their address: the category profile's test. */
  pages: PageSelection
  session: Session
}>

/** The test a sitemap address must pass to be collected, and the words for what it selects in the run's report. */
type PageSelection = Readonly<{ isWanted: (page: CatalogPage) => boolean; statKey: 'battery_pages' | 'category_pages'; noun: string }>

/** Batteries keep their own test and words; another profile brings its own test (`src/core/profiles`). */
function pageSelectionOf(profile: ProfileId): PageSelection {
  if (profile === 'batteries') return { isWanted: isBatteryPage, statKey: 'battery_pages', noun: 'battery page' }
  const definition = categoryProfile(profile)
  return { isWanted: definition.isFleetFarmPage, statKey: 'category_pages', noun: `${definition.labels.unit} page` }
}

type Answer =
  | Readonly<{ kind: 'page'; body: string }>
  /** The task was marked failed or gone; the job carries on. */
  | Readonly<{ kind: 'task_failed' }>
  /** The job must end now with this result. */
  | Readonly<{ kind: 'stop'; result: StageResult }>

type Discovery = Readonly<{ pages: readonly CatalogPage[]; sitemapFiles: number; isComplete: boolean; reusedFromRun: number | null }>

const failed = (errorCode: string, errorDetail: string): StageResult => ({ status: 'failed', errorCode, errorDetail })
const tasksOf = (work: Work): readonly FetchTask[] => createFetchTaskRepository(work.deps.db).findByRun(work.runId, work.retailer.id)
const isOutOfTime = (work: Work): boolean => work.deps.now() - work.session.startedAt >= work.deps.limits.softJobLimitMs

/** Checks the stop conditions right before a write: once aborted, the job is no longer ours. */
const assertStillOurs = (work: Work): void => {
  if (work.context.signal.aborted) work.context.checkpoint()
}

async function waitForTurn(work: Work): Promise<void> {
  const { session, deps } = work
  const wait = session.lastCallAt === null ? 0 : session.lastCallAt + session.paceMs - deps.now()
  if (wait <= 0) return
  try {
    await deps.sleep(wait, work.context.signal)
  } catch (error) {
    work.context.checkpoint()
    throw error
  }
}

function archive(work: Work, task: FetchTask, response: DirectResponse, extension: ArchiveExtension): void {
  assertStillOurs(work)
  const capturedAt = work.deps.now()
  writeTransaction(work.deps.db, (tx) => {
    const snapshot = work.deps.snapshots.save(tx, {
      retailerId: work.retailer.id,
      retailerSlug: work.retailer.slug,
      kind: task.kind,
      url: task.url,
      body: response.body,
      storeIdSeen: null,
      capturedAt,
      captureMode: 'direct',
      extension,
    })
    createFetchTaskRepository(tx).markDone(task.id, { jobId: work.context.job.id, snapshotId: snapshot.id, httpStatus: response.httpStatus, fetchedAt: capturedAt })
  })
}

/**
 * The site refused us. The task is marked, the retailer is left alone for a
 * while, and the job ends waiting for a person: a refusal is never retried.
 */
function onRefusal(work: Work, task: FetchTask, error: SourceError): Answer {
  const { deps, retailer } = work
  const now = deps.now()
  const until = now + deps.limits.blockForMs
  writeTransaction(deps.db, (tx) => {
    createFetchTaskRepository(tx).markNotDone(task.id, { jobId: work.context.job.id, status: 'blocked', outcomeCode: 'refused', httpStatus: error.httpStatus, fetchedAt: now })
    createRetailerRepository(tx).blockUntil(retailer.id, until, now)
  })
  deps.log.warn('direct_refused', { retailer: retailer.slug, url: task.url, status: error.httpStatus, detail: error.message })
  const errorDetail = `${retailer.name} refused a request (${error.message}) for ${new URL(task.url).pathname}. Nothing more was asked for and nothing is retried; no collect job for ${retailer.name} starts before ${new Date(until).toISOString()}`
  return { kind: 'stop', result: { status: 'blocked', errorCode: 'refused', errorDetail } }
}

/** What a failed request means for the job. A refusal or a forbidden host ends it; anything else fails only the task. */
function onRequestError(work: Work, task: FetchTask, error: unknown): Answer {
  if (work.context.signal.aborted) work.context.checkpoint()
  if (!(error instanceof SourceError)) throw error
  if (error.code === 'refused') return onRefusal(work, task, error)
  if (error.code === 'host_not_allowed') return { kind: 'stop', result: failed('host_not_allowed', error.message) }
  // A page that is not there, or that sends us elsewhere, is an answer, not a failure of the site.
  if (error.code !== 'not_found' && error.code !== 'redirected_away') work.session.failedInRow += 1
  createFetchTaskRepository(work.deps.db).markNotDone(task.id, {
    jobId: work.context.job.id,
    status: 'failed',
    outcomeCode: error.code,
    httpStatus: error.httpStatus,
    fetchedAt: work.deps.now(),
  })
  work.deps.log.warn('direct_request_failed', { retailer: work.retailer.slug, url: task.url, code: error.code, detail: error.message })
  return { kind: 'task_failed' }
}

/**
 * A product page that answered from another product's address: an old item
 * that now leads to its successor, or to a list. It is not the product the
 * task was for, so it is not kept as that product.
 */
const isAnotherPage = (work: Work, task: FetchTask, response: DirectResponse): boolean =>
  task.kind === 'detail' && catalogPageOf(response.finalUrl, work.host)?.itemNumber !== catalogPageOf(task.url, work.host)?.itemNumber

/** One paced request for one task. A usable answer is archived before anything reads it. */
async function request(work: Work, task: FetchTask, extension: ArchiveExtension): Promise<Answer> {
  const { session } = work
  work.context.checkpoint()
  await waitForTurn(work)
  work.context.checkpoint()
  session.requests += 1
  const { robots } = session
  const mayFollow = robots === null ? undefined : (url: URL): boolean => isPathAllowed(robots, url.pathname + url.search)
  try {
    const response = await work.provider.source.fetch({ url: task.url, mayFollow }, work.context.signal)
    if (isAnotherPage(work, task, response)) {
      return onRequestError(work, task, new SourceError('redirected_away', `The page now answers from ${new URL(response.finalUrl).pathname}`, response.httpStatus))
    }
    archive(work, task, response, extension)
    session.failedInRow = 0
    return { kind: 'page', body: response.body }
  } catch (error) {
    return onRequestError(work, task, error)
  } finally {
    // Taken when the request ends, so the gap is measured from the answer.
    session.lastCallAt = work.deps.now()
  }
}

/** The archived answer to a task already done, or null when it has none. A sitemap file that is not there was read, and is empty. */
function recall(work: Work, task: FetchTask): string | null {
  if (task.status === 'failed' && task.kind === 'listing' && task.outcomeCode === 'not_found') return EMPTY_SITEMAP
  if (task.status !== 'done' || task.snapshotId === null) return null
  const snapshot = createSnapshotRepository(work.deps.db).findById(task.snapshotId)
  return snapshot === null ? null : work.deps.snapshots.read(snapshot)
}

/** The answer to a listing request: from the archive when this run already has it, from the site otherwise. */
async function listingBody(work: Work, url: string, extension: ArchiveExtension): Promise<string | Answer> {
  const task = createFetchTaskRepository(work.deps.db).ensure({ pipelineRunId: work.runId, retailerId: work.retailer.id, url, kind: 'listing' })
  const archived = recall(work, task)
  if (archived !== null) return archived
  const answer = await request(work, task, extension)
  if (answer.kind === 'page') return answer.body
  // robots.txt is read again on its own terms; any other listing that is gone was read, and lists nothing.
  const after = createFetchTaskRepository(work.deps.db).findByUrl(work.runId, work.retailer.id, url)
  return url.endsWith(ROBOTS_PATH) || after === null ? answer : (recall(work, after) ?? answer)
}

/**
 * robots.txt, read at the start of every run (RFC 9309). A file that does not
 * exist forbids nothing. One that cannot be read forbids everything: the run
 * asks for nothing more.
 */
async function fetchRobots(work: Work): Promise<RobotsRules | StageResult> {
  const answer = await listingBody(work, `https://${work.host}${ROBOTS_PATH}`, 'txt')
  if (typeof answer === 'string') return parseRobots(answer, work.deps.robotsAgentToken)
  if (answer.kind === 'stop') return answer.result
  const task = createFetchTaskRepository(work.deps.db).findByUrl(work.runId, work.retailer.id, `https://${work.host}${ROBOTS_PATH}`)
  if (task?.outcomeCode === 'not_found') return parseRobots('', work.deps.robotsAgentToken)
  return failed('robots_unavailable', `${work.retailer.name}'s robots.txt could not be read, so no page was asked for`)
}

/**
 * robots.txt's rules, kept for the rest of the job, with the pace it asks
 * for. A crawl delay longer than this collector will wait stops the job.
 */
async function readRobots(work: Work): Promise<RobotsRules | StageResult> {
  const robots = await fetchRobots(work)
  if ('status' in robots) return robots
  const crawlDelayMs = (robots.crawlDelaySeconds ?? 0) * 1_000
  if (crawlDelayMs > work.deps.limits.maxCrawlDelayMs) {
    return failed('crawl_delay_too_long', `${work.retailer.name}'s robots.txt asks for ${robots.crawlDelaySeconds} seconds between requests, longer than this collector waits, so nothing more was asked for`)
  }
  work.session.paceMs = Math.max(work.session.paceMs, crawlDelayMs)
  work.session.robots = robots
  return robots
}

const allowedBy = (robots: RobotsRules, url: string): boolean => isPathAllowed(robots, new URL(url).pathname + new URL(url).search)

type SitemapFiles = Readonly<{ files: readonly string[] }>

/** The sitemap files an index names that may be read: on the retailer's host, allowed by robots.txt. */
function sitemapFilesOf(work: Work, robots: RobotsRules, index: string): SitemapFiles | StageResult {
  const sitemap = extractSitemap(index)
  if (!sitemap.ok) return failed('sitemap_unreadable', `The sitemap index could not be read: ${sitemap.detail}`)
  // An entry that is itself a list of pages is the only file there is.
  if (sitemap.value.kind === 'urlset') return { files: [work.entryUrl] }
  // Each file is asked for at an address built from its path, never as written: no port, no credentials, our host.
  const files = sitemap.value.locations.flatMap((location) => {
    try {
      const url = new URL(location)
      const rebuilt = `https://${work.host}${url.pathname}${url.search}`
      return url.protocol === 'https:' && url.hostname === work.host && url.port === '' && allowedBy(robots, rebuilt) ? [rebuilt] : []
    } catch {
      return []
    }
  })
  if (files.length > work.deps.limits.maxSitemapFiles) {
    return failed('sitemap_too_large', `The sitemap index names ${files.length} files, more than the ${work.deps.limits.maxSitemapFiles} read`)
  }
  return { files }
}

/** The run's category's pages among the addresses, allowed by robots.txt, each item once. */
function batteryPages(work: Work, robots: RobotsRules, locations: readonly string[]): readonly CatalogPage[] {
  const pages = locations.flatMap((location) => catalogPageOf(location, work.host) ?? []).filter((page) => work.pages.isWanted(page) && isPathAllowed(robots, page.path))
  return [...new Map(pages.map((page) => [page.itemNumber, page])).values()]
}

/** The pages of a sitemap file, read from its archived answer. */
const locationsIn = (body: string): readonly string[] => {
  const sitemap = extractSitemap(body)
  return sitemap.ok && sitemap.value.kind === 'urlset' ? sitemap.value.locations : []
}

/** An archived answer, or null when its file is damaged or gone: an earlier reading is then not reused, and the sitemap is read afresh. */
function recallOrNull(work: Work, task: FetchTask): string | null {
  try {
    return recall(work, task)
  } catch (error) {
    work.deps.log.warn('direct_archive_unusable', { retailer: work.retailer.slug, taskId: task.id, error: error instanceof Error ? error.name : 'Error' })
    return null
  }
}

/**
 * A recent sitemap reading, whole, from this run or an earlier one: the index
 * and every file it names answered within the reuse window. Null when there
 * is none, and a new reading is made.
 */
function recentDiscovery(work: Work, robots: RobotsRules): Discovery | null {
  const tasks = createFetchTaskRepository(work.deps.db)
  const since = work.deps.now() - work.deps.limits.discoveryMaxAgeMs
  for (const runId of tasks.findRunsWithDone(work.retailer.id, work.entryUrl, since)) {
    const byUrl = new Map(tasks.findByRun(runId, work.retailer.id).map((task) => [task.url, task]))
    const indexTask = byUrl.get(work.entryUrl)
    const index = indexTask === undefined ? null : recallOrNull(work, indexTask)
    const named = index === null ? null : sitemapFilesOf(work, robots, index)
    if (named === null || 'status' in named) continue
    const bodies = named.files.map((file) => {
      const task = byUrl.get(file)
      return task === undefined || (task.fetchedAt ?? 0) < since ? null : recallOrNull(work, task)
    })
    if (bodies.every((body): body is string => body !== null)) {
      return { pages: batteryPages(work, robots, bodies.flatMap(locationsIn)), sitemapFiles: named.files.length, isComplete: true, reusedFromRun: runId === work.runId ? null : runId }
    }
  }
  return null
}

/** Reads the sitemap afresh: the index, then each file it names. */
async function readSitemap(work: Work, robots: RobotsRules): Promise<Discovery | StageResult> {
  const index = await listingBody(work, work.entryUrl, 'xml')
  if (typeof index !== 'string') return index.kind === 'stop' ? index.result : failed('sitemap_unavailable', `${work.retailer.name}'s sitemap could not be read`)
  const named = sitemapFilesOf(work, robots, index)
  if ('status' in named) return named
  let bodies: readonly string[] = []
  for (const file of named.files) {
    if (work.session.failedInRow >= work.deps.limits.maxFailedInRow || isOutOfTime(work)) break
    const body = file === work.entryUrl ? index : await listingBody(work, file, 'xml')
    if (typeof body !== 'string' && body.kind === 'stop') return body.result
    if (typeof body === 'string') bodies = [...bodies, body]
    work.context.reportProgress(bodies.length, named.files.length)
  }
  return { pages: batteryPages(work, robots, bodies.flatMap(locationsIn)), sitemapFiles: named.files.length, isComplete: bodies.length === named.files.length, reusedFromRun: null }
}

/** Adds a product-page task for each battery page, up to the run's cap; products never read go first. */
function planProducts(work: Work, pages: readonly CatalogPage[]): void {
  const { deps, retailer } = work
  const known = new Map(createProductRepository(deps.db).findByExternalIds(retailer.id, pages.map((page) => page.itemNumber)).map((product) => [product.externalId, product]))
  const planned = new Set(tasksOf(work).flatMap((task) => (task.kind === 'detail' ? [task.url] : [])))
  const cap = Math.min(deps.limits.maxProductPagesPerRun, retailer.pacing?.max_pages_per_query ?? deps.limits.maxProductPagesPerRun)
  const lastRead = (page: CatalogPage): number => known.get(page.itemNumber)?.detailsFetchedAt ?? -1
  const wanted = pages.map((page) => ({ page, url: `https://${work.host}${page.path}` })).filter(({ url }) => !planned.has(url))
  const room = Math.max(0, cap - planned.size)
  const chosen = wanted.toSorted((left, right) => lastRead(left.page) - lastRead(right.page)).slice(0, room)
  assertStillOurs(work)
  writeTransaction(deps.db, (tx) => {
    const tasks = createFetchTaskRepository(tx)
    chosen.forEach(({ page, url }) =>
      tasks.ensure({ pipelineRunId: work.runId, retailerId: retailer.id, url, kind: 'detail', productId: known.get(page.itemNumber)?.id ?? null }),
    )
  })
}

/** Asks for every pending product page in turn, until they are done, time runs out, or the site stops answering. */
async function readProductPages(work: Work): Promise<StageResult | null> {
  for (;;) {
    const all = tasksOf(work).filter((task) => task.kind === 'detail')
    work.context.reportProgress(all.filter((task) => task.status !== 'pending').length, all.length)
    const task = all.find((candidate) => candidate.status === 'pending')
    if (task === undefined || work.session.failedInRow >= work.deps.limits.maxFailedInRow) return null
    if (isOutOfTime(work)) {
      work.session.outOfTime = true
      return null
    }
    const answer = await request(work, task, 'html')
    if (answer.kind === 'stop') return answer.result
  }
}

function conclude(work: Work, discovery: Discovery): StageResult {
  const details = tasksOf(work).filter((task) => task.kind === 'detail')
  const read = details.filter((task) => task.status === 'done').length
  const gone = details.filter((task) => task.status === 'failed' && task.outcomeCode === 'not_found').length
  const left = details.filter((task) => task.status === 'pending').length
  const { noun } = work.pages
  const stats = {
    requests: work.session.requests,
    sitemap_files: discovery.sitemapFiles,
    sitemap_reused: discovery.reusedFromRun === null ? 0 : 1,
    [work.pages.statKey]: discovery.pages.length,
    product_pages: details.length,
    product_pages_read: read,
    product_pages_gone: gone,
    product_pages_failed: details.length - read - gone - left,
    product_pages_left: left,
  }
  work.deps.log.info('direct_collected', { retailer: work.retailer.slug, ...stats })
  if (discovery.pages.length === 0 && !discovery.isComplete) {
    return { status: 'failed', stats, errorCode: 'sitemap_unavailable', errorDetail: `${work.retailer.name}'s sitemap could not be read in full, and what was read lists no ${noun}` }
  }
  if (discovery.pages.length === 0) return { status: 'failed', stats, errorCode: 'no_products_found', errorDetail: `${work.retailer.name}'s sitemap lists no ${noun}` }
  if (read === 0) return { status: 'failed', stats, errorCode: 'nothing_collected', errorDetail: `No product page of ${work.retailer.name} could be read` }
  const ranFor = `${Math.floor((work.deps.now() - work.session.startedAt) / MINUTE_MS)} minutes`
  if (work.session.outOfTime) return { status: 'partial', stats, errorCode: 'out_of_time', errorDetail: `Stopped after ${ranFor}; ${left} product page(s) are left for a later run` }
  if (!discovery.isComplete) return { status: 'partial', stats, errorCode: 'sitemap_incomplete', errorDetail: `Only part of the sitemap could be read, so some ${noun}s may be missing` }
  if (left > 0 || stats.product_pages_failed > 0) {
    return { status: 'partial', stats, errorCode: 'requests_failed', errorDetail: `${stats.product_pages_failed + left} of ${details.length} product page(s) could not be read; they are asked for again in a later run` }
  }
  return { status: 'succeeded', stats }
}

async function collect(work: Work): Promise<StageResult> {
  const robots = await readRobots(work)
  if ('status' in robots) return robots
  if (!allowedBy(robots, work.entryUrl)) return failed('robots_disallowed', `${work.retailer.name}'s robots.txt does not allow its sitemap to be read`)
  const discovery = recentDiscovery(work, robots) ?? (await readSitemap(work, robots))
  if ('status' in discovery) return discovery
  planProducts(work, discovery.pages)
  return (await readProductPages(work)) ?? conclude(work, discovery)
}

/** The sitemap index the run starts from: the retailer's active entry for the run's category or one above it. */
function entryUrlOf(db: Db, retailerId: number, rootCategoryId: number): string | null {
  const inRun = new Set(createCategoryRepository(db).findActiveSubtreeIds(rootCategoryId))
  return createRetailerCategoryRepository(db).findByRetailer(retailerId).find((entry) => entry.isActive && inRun.has(entry.categoryId))?.entryUrl ?? null
}

export function createDirectAcquireStage(deps: DirectAcquireDeps): StageHandler {
  return async (context) => {
    const { job } = context
    const retailer = job.retailerId === null ? null : createRetailerRepository(deps.db).findById(job.retailerId)
    const run = createPipelineRunRepository(deps.db).findById(job.pipelineRunId)
    if (retailer === null || run === null) return failed('bad_job', 'The job names no retailer or run')
    if (retailer.acquireMode !== 'direct') return { status: 'succeeded', stats: { requests: 0 } }
    const entryUrl = entryUrlOf(deps.db, retailer.id, run.categoryId)
    if (entryUrl === null) return failed('nothing_to_collect', 'This retailer has no active entry for the category')
    const host = new URL(entryUrl).hostname
    const pages = pageSelectionOf(profileIdOf(createCategoryRepository(deps.db).findById(run.categoryId)?.matchingProfile ?? null))
    const provider = deps.connect(retailer)
    const session: Session = {
      // An earlier job may have asked moments ago: the pace holds across jobs.
      lastCallAt: createFetchTaskRepository(deps.db).lastRequestedAt(retailer.id),
      requests: 0,
      failedInRow: 0,
      startedAt: deps.now(),
      outOfTime: false,
      paceMs: provider.minDelayMs,
      robots: null,
    }
    return collect({ deps, context, retailer, provider, runId: run.id, entryUrl, host, pages, session })
  }
}
