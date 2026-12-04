import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { findDefaultCategorySlug, loadPipelineStatus } from '@/db/queries/pipeline-status'
import { createCategoryRepository } from '@/db/repositories/categories'
import { createJobRepository } from '@/db/repositories/jobs'
import { cancelRun, completeJob, startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import { acquireWorkerLease } from '@/db/worker-lease'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const HISTORY = 10

describe('loadPipelineStatus', () => {
  let database: TestDatabase
  const load = (now = FIXED_NOW) => loadPipelineStatus(database.db, 'batteries', now, HISTORY)

  beforeEach(() => {
    database = createTestDatabase()
    seedDatabase(database.db, FIXED_NOW)
  })

  afterEach(() => {
    database.destroy()
  })

  it('shows the planned steps and no run before the first run', () => {
    const status = load()
    expect(status).toMatchObject({
      category: { slug: 'batteries', name: 'Batteries', isActive: true },
      run: null,
      isActive: false,
      history: [],
      asOf: FIXED_NOW,
    })
    expect(status?.steps.map((step) => [step.key, step.status, step.jobsTotal])).toEqual([
      ['collect', 'not_started', 6],
      ['match', 'not_started', 1],
      ['compare', 'not_started', 2],
      ['recommend', 'not_started', 1],
    ])
  })

  it('reports what the seeded setup still lacks: our own store', () => {
    expect(load()?.setup).toEqual({ isReady: false, issues: ["Lowe's has no store set"] })
    database.sqlite.prepare("update retailers set store_id = '1234' where role = 'self'").run()
    expect(load()?.setup).toEqual({ isReady: true, issues: [] })
  })

  it('asks no store of a retailer read from its own site, and names where each retailer\'s prices come from, ours first', () => {
    const fleetFarm = createTestDatabase()
    try {
      seedDatabase(fleetFarm.db, FIXED_NOW, { selfRetailer: 'fleetfarm' })
      const status = loadPipelineStatus(fleetFarm.db, 'batteries', FIXED_NOW, HISTORY)
      expect(status?.setup).toEqual({ isReady: true, issues: [] })
      expect(status?.sources).toEqual([
        { name: 'Fleet Farm', role: 'self', acquireMode: 'direct', storeId: null },
        { name: 'The Home Depot', role: 'competitor', acquireMode: 'api', storeId: '4928' },
      ])
    } finally {
      fleetFarm.destroy()
    }
  })

  it('reports a switched-off category, missing entry points and no retailers', () => {
    const categories = createCategoryRepository(database.db)
    categories.setActive(categories.findBySlug('batteries')?.id ?? 0, false, FIXED_NOW)
    database.sqlite.prepare("update retailers set store_id = '1234' where role = 'self'").run()
    database.sqlite.prepare('update retailer_categories set is_active = 0').run()
    expect([...(load()?.setup.issues ?? [])].sort()).toEqual([
      'Batteries is switched off',
      "Lowe's has no entry point for Batteries",
      'The Home Depot has no entry point for Batteries',
    ])
    database.sqlite.prepare('update retailers set is_active = 0').run()
    expect(load()?.setup.issues).toEqual(['Batteries is switched off', 'No retailer is switched on'])
    expect(load()?.steps.every((step) => step.jobsTotal === 0)).toBe(true)
  })

  it('follows a run: queued, running with progress, then cancelled, with history', () => {
    const run = startRun(database.db, 'batteries', FIXED_NOW)
    expect(load()).toMatchObject({ isActive: true, run: { id: run.id, status: 'running', trigger: 'manual' } })
    expect(load()?.steps[0].status).toBe('queued')

    const jobs = createJobRepository(database.db)
    // A live worker: only the lease holder can claim, and a cancel waits for it.
    acquireWorkerLease(database.db, { workerId: 'w', pid: process.pid }, FIXED_NOW + 5)
    const first = jobs.claimNext('w', FIXED_NOW + 10)
    completeJob(database.db, first?.id ?? 0, 'w', { status: 'succeeded' }, FIXED_NOW + 20)
    const second = jobs.claimNext('w', FIXED_NOW + 30)
    jobs.setProgress(second?.id ?? 0, 'w', 1, 3, FIXED_NOW + 40)
    expect(load(FIXED_NOW + 50)?.steps[0]).toMatchObject({
      status: 'running',
      jobsDone: 1,
      jobsTotal: 6,
      currentStage: 'extract',
      taskDone: 1,
      taskTotal: 3,
      // Ten on the first job and twenty so far on the second: the ten between them were not worked.
      durationMs: 30,
    })

    expect(load(FIXED_NOW + 50)?.isCancelling).toBe(false)
    cancelRun(database.db, run.id, FIXED_NOW + 60)
    expect(load(FIXED_NOW + 65)).toMatchObject({ isActive: true, isCancelling: true })
    completeJob(database.db, second?.id ?? 0, 'w', { status: 'cancelled' }, FIXED_NOW + 70)
    const after = load(FIXED_NOW + 80)
    expect(after).toMatchObject({ isActive: false, isCancelling: false, run: { status: 'cancelled', finishedAt: FIXED_NOW + 70 } })
    expect(after?.steps[0].status).toBe('cancelled')

    const next = startRun(database.db, 'batteries', FIXED_NOW + 90)
    expect(load(FIXED_NOW + 100)?.history.map((entry) => entry.id)).toEqual([next.id, run.id])
  })

  it('returns null for an unknown category and finds the default one', () => {
    expect(loadPipelineStatus(database.db, 'no-such', FIXED_NOW, HISTORY)).toBeNull()
    expect(findDefaultCategorySlug(database.db)).toBe('batteries')
    database.sqlite.pragma('foreign_keys = OFF')
    database.sqlite.prepare('delete from categories').run()
    expect(findDefaultCategorySlug(database.db)).toBeNull()
  })
})
