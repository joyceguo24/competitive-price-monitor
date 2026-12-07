import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isNamedStat } from '@/app/runs/labels'
import { createDirectReplaySource } from '@/acquire/direct-replay'
import type { DirectResponse, DirectSource } from '@/acquire/direct-source'
import { createSnapshotStore, type SnapshotStore } from '@/acquire/snapshot-store'
import { SourceError, type SourceRequest } from '@/acquire/source'
import { DEFAULTS } from '@/config/defaults'
import { createFetchTaskRepository } from '@/db/repositories/fetch-tasks'
import { createJobRepository, type Job } from '@/db/repositories/jobs'
import { createPriceObservationRepository } from '@/db/repositories/price-observations'
import { createProductRepository } from '@/db/repositories/products'
import { createRetailerRepository, type Retailer } from '@/db/repositories/retailers'
import { cancelRun, startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { silentLogger } from '@/lib/logger'
import { createDirectAcquireStage, type DirectAcquireDeps, type DirectLimits } from '@/pipeline/stages/direct-acquire'
import { createDirectExtractStage } from '@/pipeline/stages/direct-extract'
import type { StageContext } from '@/pipeline/stage'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const SITE = 'https://www.fleetfarm.com'
const FIXTURES = path.resolve('tests/fixtures/replay/fleetfarm')
const DAY_MS = 24 * 60 * 60 * 1000
const PACE_MS = 5_000

/** The eight battery pages of the saved sitemap, in the order it lists them. */
const BATTERY_PAGES = [
  '/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567',
  '/detail/energizer-max-aa-alkaline-batteries-16-pk/0000000218193',
  '/detail/powermax-aa-alkaline-batteries-48-pk/0000101809399',
  '/detail/energizer-2032-3v-lithium-coin-batteries-2-pk/0000000069516',
  '/detail/eveready-gold-9v-alkaline-battery-1-pk-/0000000236152',
  '/detail/rayovac-aa-nimh-rechargeable-batteries-4-pk/0000000258579',
  '/detail/energizer-max-c-cell-alkaline-batteries/0000000069588',
  '/detail/duracell-coppertop-d-batteries-8-pk/0000000202770',
].map((page) => `${SITE}${page}`)
const SITEMAP = [`${SITE}/sitemap.xml`, `${SITE}/sitemap/0.xml`, `${SITE}/sitemap/1.xml`]
const ROBOTS = `${SITE}/robots.txt`

const LIMITS: DirectLimits = {
  minDelayMs: PACE_MS,
  maxCrawlDelayMs: 30_000,
  maxProductPagesPerRun: 250,
  maxSitemapFiles: 60,
  discoveryMaxAgeMs: 7 * DAY_MS,
  softJobLimitMs: 25 * 60 * 1000,
  maxFailedInRow: 3,
  blockForMs: DAY_MS,
}

type Site = DirectSource & Readonly<{ requests: () => readonly string[] }>

/** An answer that arrived from another address than the one asked for, after a redirect. */
type Moved = Readonly<{ movedTo: string; body: string }>

/** The saved site, with some addresses answered otherwise. Every request takes `latencyMs` of the test clock. */
function siteWith(clock: { now: number }, overrides: Readonly<Record<string, string | SourceError | Moved>> = {}, latencyMs = 500): Site {
  const replay = createDirectReplaySource(FIXTURES)
  const asked: string[] = []
  return {
    requests: () => [...asked],
    fetch: async (request: SourceRequest, signal: AbortSignal): Promise<DirectResponse> => {
      asked.push(request.url)
      clock.now += latencyMs
      const override = overrides[request.url]
      if (override instanceof SourceError) throw override
      if (typeof override === 'object') return { body: override.body, httpStatus: 200, finalUrl: override.movedTo }
      if (override !== undefined) return { body: override, httpStatus: 200, finalUrl: request.url }
      return replay.fetch(request, signal)
    },
  }
}

describe('collecting a retailer’s own pages (decision 21)', () => {
  let database: TestDatabase
  let rawDirectory: string
  let snapshots: SnapshotStore
  let fleetFarm: Retailer
  let clock: { now: number }
  let waits: number[]

  const context = (job: Job): StageContext => ({ job, checkpoint: () => undefined, reportProgress: () => undefined, signal: new AbortController().signal })
  const deps = (site: Site, limits: Partial<DirectLimits> = {}): DirectAcquireDeps => ({
    db: database.db,
    snapshots,
    connect: () => ({ source: site, minDelayMs: PACE_MS }),
    limits: { ...LIMITS, ...limits },
    robotsAgentToken: DEFAULTS.direct.robotsAgentToken,
    now: () => clock.now,
    sleep: async (ms) => {
      waits.push(ms)
      clock.now += ms
    },
    log: silentLogger,
  })
  const jobOf = (runId: number, stage: Job['stage']): Job => {
    const jobs = createJobRepository(database.db)
    return jobs.findByRun(runId).find((job) => job.stage === stage && job.retailerId === fleetFarm.id) ?? jobs.enqueue({ pipelineRunId: runId, stage, retailerId: fleetFarm.id, planIndex: 99 }, clock.now)
  }
  const newRun = (): number => startRun(database.db, 'batteries', clock.now).id
  const collect = (site: Site, runId = newRun(), limits: Partial<DirectLimits> = {}) => createDirectAcquireStage(deps(site, limits))(context(jobOf(runId, 'acquire')))
  const extract = (runId: number) =>
    createDirectExtractStage({ db: database.db, snapshots, minProductDataBps: DEFAULTS.direct.minProductDataBps, now: () => clock.now, log: silentLogger })(context(jobOf(runId, 'extract')))
  const tasks = (runId: number) => createFetchTaskRepository(database.db).findByRun(runId, fleetFarm.id)

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
    rawDirectory = mkdtempSync(path.join(tmpdir(), 'pricing-agent-direct-'))
    snapshots = createSnapshotStore(rawDirectory)
    fleetFarm = createRetailerRepository(database.db).findBySlug('fleetfarm') as Retailer
    clock = { now: FIXED_NOW }
    waits = []
  })

  afterEach(() => {
    database.destroy()
    rmSync(rawDirectory, { recursive: true, force: true })
  })

  it('reads robots.txt, the sitemap, then every battery page and nothing else, one request at a time at the set pace', async () => {
    const site = siteWith(clock)
    const runId = newRun()
    const result = await collect(site, runId)
    expect(site.requests()).toEqual([ROBOTS, ...SITEMAP, ...BATTERY_PAGES])
    // Every request after the first waited out the pace, measured from the answer before it.
    expect(waits).toHaveLength(site.requests().length - 1)
    expect(waits.every((wait) => wait === PACE_MS)).toBe(true)
    expect(result).toEqual({
      status: 'succeeded',
      stats: {
        requests: 12,
        sitemap_files: 2,
        sitemap_reused: 0,
        battery_pages: 8,
        product_pages: 8,
        product_pages_read: 7,
        product_pages_gone: 1,
        product_pages_failed: 0,
        product_pages_left: 0,
      },
    })
    // A page that is not there is an answer, recorded as such.
    expect(tasks(runId).find((task) => task.url.endsWith('0000000202770'))).toMatchObject({ status: 'failed', outcomeCode: 'not_found', httpStatus: 404 })
  })

  it('archives every answer before it is used, the pages compressed, and never counts them against the data API budget', async () => {
    const runId = newRun()
    await collect(siteWith(clock), runId)
    const files = readdirSync(path.join(rawDirectory, 'fleetfarm', new Date(FIXED_NOW).toISOString().slice(0, 7)))
    expect(files.filter((name) => name.endsWith('.html.gz'))).toHaveLength(7)
    expect(files.filter((name) => name.endsWith('.xml.gz'))).toHaveLength(3)
    expect(files.filter((name) => name.endsWith('.txt'))).toHaveLength(1)
    expect(createFetchTaskRepository(database.db).countAnsweredSince(0)).toBe(0)
    expect(createFetchTaskRepository(database.db).lastAnsweredAt()).toBeNull()
  })

  it('reads the sitemap again only once the last reading is a week old', async () => {
    const first = newRun()
    await collect(siteWith(clock), first)
    cancelRun(database.db, first, clock.now)
    clock.now += 2 * DAY_MS
    const second = siteWith(clock)
    const secondRun = newRun()
    const reused = await collect(second, secondRun)
    expect(second.requests()).toEqual([ROBOTS, ...BATTERY_PAGES])
    expect(reused).toMatchObject({ status: 'succeeded', stats: { sitemap_reused: 1, battery_pages: 8 } })
    cancelRun(database.db, secondRun, clock.now)
    clock.now += 6 * DAY_MS
    const third = siteWith(clock)
    await collect(third)
    expect(third.requests()).toEqual([ROBOTS, ...SITEMAP, ...BATTERY_PAGES])
  })

  it('stops at the first refusal, asks for nothing more, and leaves the retailer alone for a day', async () => {
    const refused = new SourceError('refused', 'www.fleetfarm.com refused the request (HTTP 403)', 403)
    const site = siteWith(clock, { [BATTERY_PAGES[2] ?? '']: refused })
    const runId = newRun()
    const result = await collect(site, runId)
    expect(site.requests()).toEqual([ROBOTS, ...SITEMAP, ...BATTERY_PAGES.slice(0, 3)])
    expect(result).toMatchObject({ status: 'blocked', errorCode: 'refused' })
    expect(result.errorDetail).toContain('/detail/powermax-aa-alkaline-batteries-48-pk/0000101809399')
    expect(tasks(runId).find((task) => task.url === BATTERY_PAGES[2])).toMatchObject({ status: 'blocked', outcomeCode: 'refused', httpStatus: 403 })
    expect(createRetailerRepository(database.db).findBySlug('fleetfarm')?.blockedUntil).toBe(clock.now + DAY_MS)
  })

  it('treats a refusal of robots.txt or the sitemap the same way', async () => {
    const refused = new SourceError('refused', 'bot check', 200)
    const robots = siteWith(clock, { [ROBOTS]: refused })
    expect(await collect(robots)).toMatchObject({ status: 'blocked', errorCode: 'refused' })
    expect(robots.requests()).toEqual([ROBOTS])
  })

  it('asks for nothing when robots.txt cannot be read, and for anything it allows when it does not exist', async () => {
    const down = siteWith(clock, { [ROBOTS]: new SourceError('transient', 'HTTP 503', 503) })
    const downRun = newRun()
    expect(await collect(down, downRun)).toMatchObject({ status: 'failed', errorCode: 'robots_unavailable' })
    expect(down.requests()).toEqual([ROBOTS])
    cancelRun(database.db, downRun, clock.now)
    const missing = siteWith(clock, { [ROBOTS]: new SourceError('not_found', 'HTTP 404', 404) })
    expect(await collect(missing)).toMatchObject({ status: 'succeeded' })
    expect(missing.requests()).toHaveLength(12)
  })

  it('keeps to what robots.txt allows: no sitemap when it is closed, no page it closes', async () => {
    const closedSitemap = siteWith(clock, { [ROBOTS]: 'User-agent: *\nDisallow: /sitemap\n' })
    const closedRun = newRun()
    expect(await collect(closedSitemap, closedRun)).toMatchObject({ status: 'failed', errorCode: 'robots_disallowed' })
    expect(closedSitemap.requests()).toEqual([ROBOTS])
    cancelRun(database.db, closedRun, clock.now)
    const closedPages = siteWith(clock, { [ROBOTS]: 'User-agent: *\nDisallow: /detail/energizer\n' })
    const result = await collect(closedPages)
    expect(closedPages.requests().filter((url) => url.includes('/detail/energizer'))).toEqual([])
    expect(result).toMatchObject({ stats: { battery_pages: 5 } })
  })

  it('keeps the crawl delay robots.txt asks for, and stops at once when it asks for more than this collector waits', async () => {
    const slower = siteWith(clock, { [ROBOTS]: 'User-agent: *\nCrawl-delay: 12\nDisallow: /api/\n' })
    const slowRun = newRun()
    expect(await collect(slower, slowRun)).toMatchObject({ status: 'succeeded' })
    expect(waits.slice(1).every((wait) => wait === 12_000)).toBe(true)
    cancelRun(database.db, slowRun, clock.now)
    const tooSlow = siteWith(clock, { [ROBOTS]: 'User-agent: *\nCrawl-delay: 60\n' })
    expect(await collect(tooSlow)).toMatchObject({ status: 'failed', errorCode: 'crawl_delay_too_long' })
    expect(tooSlow.requests()).toEqual([ROBOTS])
  })

  it('asks for a sitemap file only on its own host and port, at an address built from its path', async () => {
    const index = `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://www.fleetfarm.com:8443/sitemap/0.xml</loc></sitemap><sitemap><loc>https://elsewhere.test/sitemap/1.xml</loc></sitemap><sitemap><loc>https://www.fleetfarm.com/sitemap/1.xml</loc></sitemap></sitemapindex>`
    const site = siteWith(clock, { [`${SITE}/sitemap.xml`]: index })
    await collect(site)
    expect(site.requests().slice(0, 3)).toEqual([ROBOTS, `${SITE}/sitemap.xml`, `${SITE}/sitemap/1.xml`])
  })

  it('reads no page that sends the request away, and keeps no page that answers for another product: each costs only itself', async () => {
    const away = new SourceError('redirected_away', 'The page redirects to an address this retailer may not call', 301)
    const page = '<html><head><link rel="canonical" href="https://www.fleetfarm.com/detail/other/0000000000999"/></head></html>'
    const site = siteWith(clock, {
      [BATTERY_PAGES[0] ?? '']: away,
      [BATTERY_PAGES[1] ?? '']: { movedTo: `${SITE}/detail/other/0000000000999`, body: page },
      [BATTERY_PAGES[2] ?? '']: away,
      [BATTERY_PAGES[3] ?? '']: away,
    })
    const runId = newRun()
    const result = await collect(site, runId)
    // Four in a row, and the job went on: a redirect is the site's answer, not a failure to answer.
    expect(site.requests()).toEqual([ROBOTS, ...SITEMAP, ...BATTERY_PAGES])
    expect(result).toMatchObject({ status: 'partial', errorCode: 'requests_failed', stats: { product_pages_read: 3, product_pages_failed: 4, product_pages_gone: 1 } })
    expect(tasks(runId).filter((task) => task.outcomeCode === 'redirected_away')).toHaveLength(4)
    expect(tasks(runId).find((task) => task.url === BATTERY_PAGES[1])?.snapshotId).toBeNull()
  })

  it('counts a sitemap file that is not there as read and empty, so the reading is whole and is reused', async () => {
    const first = siteWith(clock, { [`${SITE}/sitemap/0.xml`]: new SourceError('not_found', 'HTTP 404', 404) })
    const firstRun = newRun()
    expect(await collect(first, firstRun)).toMatchObject({ status: 'succeeded', stats: { sitemap_files: 2, battery_pages: 8 } })
    cancelRun(database.db, firstRun, clock.now)
    clock.now += DAY_MS
    const second = siteWith(clock)
    expect(await collect(second)).toMatchObject({ stats: { sitemap_reused: 1 } })
    expect(second.requests()).toEqual([ROBOTS, ...BATTERY_PAGES])
  })

  it('stops asking once the site has failed to answer several times in a row, and leaves the rest for a later run', async () => {
    const down = new SourceError('transient', 'The request did not complete (TimeoutError)')
    const site = siteWith(clock, Object.fromEntries(BATTERY_PAGES.slice(1, 4).map((url) => [url, down])))
    const result = await collect(site)
    expect(site.requests()).toEqual([ROBOTS, ...SITEMAP, ...BATTERY_PAGES.slice(0, 4)])
    expect(result).toMatchObject({ status: 'partial', errorCode: 'requests_failed', stats: { product_pages_read: 1, product_pages_failed: 3, product_pages_left: 4 } })
  })

  it('stops asking when its time is up, and a later job of the run carries on where it stopped without asking again', async () => {
    const runId = newRun()
    const slow = siteWith(clock, {}, 60_000)
    const first = await collect(slow, runId, { softJobLimitMs: 6 * 60_000 })
    expect(first).toMatchObject({ status: 'partial', errorCode: 'out_of_time' })
    const asked = slow.requests()
    expect(asked.length).toBeLessThan(12)
    const next = siteWith(clock)
    const second = await collect(next, runId)
    expect(second).toMatchObject({ status: 'succeeded', stats: { product_pages_read: 7, product_pages_gone: 1 } })
    // robots.txt and the sitemap come from the archive; only the pages not yet read are asked for.
    expect(next.requests()).toEqual(BATTERY_PAGES.filter((url) => !asked.includes(url)))
  })

  it('reads no more product pages in a run than the cap allows, those never read first', async () => {
    const result = await collect(siteWith(clock), newRun(), { maxProductPagesPerRun: 3 })
    expect(result).toMatchObject({ status: 'succeeded', stats: { battery_pages: 8, product_pages: 3 } })
  })

  it("picks another category's pages from the same sitemap by its profile, and says in its words when there are none", async () => {
    const site = siteWith(clock)
    const result = await collect(site, startRun(database.db, 'trash-bags', clock.now).id)
    // The saved sitemap lists batteries, lights, a fence energizer, a charger, a car battery and a shirt: no trash bag.
    expect(site.requests()).toEqual([ROBOTS, ...SITEMAP])
    expect(result).toMatchObject({ status: 'failed', errorCode: 'no_products_found', stats: { category_pages: 0, product_pages: 0 } })
    expect(result.status === 'failed' ? result.errorDetail : '').toBe("Fleet Farm's sitemap lists no bag page")
  })

  it('reports only figures the run page has a name for', async () => {
    const runId = newRun()
    const reported = [await collect(siteWith(clock), runId), await extract(runId)].flatMap((result) => Object.keys(result.stats ?? {}))
    expect(reported.filter((key) => !isNamedStat(key))).toEqual([])
  })

  it('turns the pages into products and prices, the online price read at no store, and writes nothing new a second time', async () => {
    const runId = newRun()
    await collect(siteWith(clock), runId)
    const result = await extract(runId)
    expect(result).toEqual({
      status: 'succeeded',
      stats: { pages: 7, unreadable: 0, product_records: 7, without_product_data: 1, priced: 5, observations_added: 7 },
    })
    const products = createProductRepository(database.db)
    const duracell = products.findByExternalId(fleetFarm.id, '0000000068567')
    expect(duracell).toMatchObject({ title: 'Duracell Coppertop AA Batteries - 20 Pk', brandRaw: 'Duracell', modelRaw: 'MN1500B20Z', upc: '00041333758640', isSimulated: false })
    const observations = createPriceObservationRepository(database.db)
    expect(observations.findLatestPricedBefore(duracell?.id ?? 0, clock.now + 1)).toMatchObject({ priceCents: 2049, storeId: null, pageKind: 'detail', availability: 'in_stock' })
    expect(await extract(runId)).toMatchObject({ status: 'succeeded', stats: { observations_added: 0 } })
  })

  it('writes nothing when too few pages carry product data: the pages have changed', async () => {
    const bare = '<html><head><title>AA | Fleet Farm</title></head></html>'
    const site = siteWith(clock, Object.fromEntries(BATTERY_PAGES.slice(0, 6).map((url) => [url, bare])))
    const runId = newRun()
    await collect(site, runId)
    const result = await extract(runId)
    expect(result).toMatchObject({ status: 'failed', errorCode: 'parser_drift' })
    expect(createProductRepository(database.db).countByRetailer(fleetFarm.id)).toBe(0)
  })

  it('does nothing for a retailer whose prices come another way, and fails a job that names no retailer', async () => {
    const homeDepot = createRetailerRepository(database.db).findBySlug('homedepot') as Retailer
    const runId = newRun()
    const job = createJobRepository(database.db).enqueue({ pipelineRunId: runId, stage: 'acquire', retailerId: homeDepot.id, planIndex: 98 }, clock.now)
    expect(await createDirectAcquireStage(deps(siteWith(clock)))(context(job))).toMatchObject({ status: 'succeeded' })
    const orphan = createJobRepository(database.db).enqueue({ pipelineRunId: runId, stage: 'acquire', retailerId: null, planIndex: 97 }, clock.now)
    expect(await createDirectAcquireStage(deps(siteWith(clock)))(context(orphan))).toMatchObject({ status: 'failed', errorCode: 'bad_job' })
    expect(existsSync(path.join(rawDirectory, 'fleetfarm'))).toBe(false)
  })
})
