import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, readTransaction, writeTransaction } from '@/db/connection'
import { DbError } from '@/db/errors'
import { createPipelineRunRepository } from '@/db/repositories/pipeline-runs'
import { startRun } from '@/db/run-control'
import { seedDatabase } from '@/db/seed'
import {
  acquireWorkerLease,
  findLiveWorker,
  findWorkerLease,
  isLeaseLive,
  isProcessAlive,
  releaseWorkerLease,
  renewWorkerLease,
} from '@/db/worker-lease'
import { createTestDatabase, FIXED_NOW, type TestDatabase } from './helpers'

const TTL_MS = 60_000
const DEAD_PID = 2 ** 22 + 12345
const INIT_PID = 1
const A = { workerId: 'worker-a', pid: process.pid }
const B = { workerId: 'worker-b', pid: process.pid }

describe('worker lease', () => {
  let database: TestDatabase
  const refusal = (action: () => unknown) => {
    try {
      action()
    } catch (error) {
      return error instanceof DbError ? error.code : `unexpected: ${String(error)}`
    }
    return 'no error'
  }

  beforeEach(() => {
    database = createTestDatabase()
  })

  afterEach(() => {
    database.destroy()
  })

  it('is taken by the first worker and refused to a second while the first is live', () => {
    expect(findWorkerLease(database.db)).toBeNull()
    expect(acquireWorkerLease(database.db, A, FIXED_NOW)).toEqual({ ...A, startedAt: FIXED_NOW, heartbeatAt: FIXED_NOW })
    expect(refusal(() => acquireWorkerLease(database.db, B, FIXED_NOW + 1))).toBe('worker_already_running')
    expect(findLiveWorker(database.db, FIXED_NOW + 1)?.workerId).toBe('worker-a')
  })

  it('is refused across two connections to the same file, as two processes would see it', () => {
    const other = openDatabase(database.filePath)
    try {
      acquireWorkerLease(database.db, A, FIXED_NOW)
      expect(refusal(() => acquireWorkerLease(other.db, B, FIXED_NOW))).toBe('worker_already_running')
      releaseWorkerLease(database.db, A.workerId)
      expect(acquireWorkerLease(other.db, B, FIXED_NOW + 1).workerId).toBe('worker-b')
      expect(findWorkerLease(database.db)?.workerId).toBe('worker-b')
    } finally {
      other.close()
    }
  })

  it('can be taken again by the worker that holds it', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW)
    expect(acquireWorkerLease(database.db, A, FIXED_NOW + 5).heartbeatAt).toBe(FIXED_NOW + 5)
  })

  it('expires when it is not renewed, even if the process number is in use', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW)
    expect(refusal(() => acquireWorkerLease(database.db, B, FIXED_NOW + TTL_MS))).toBe('worker_already_running')
    expect(findLiveWorker(database.db, FIXED_NOW + TTL_MS + 1)).toBeNull()
    expect(acquireWorkerLease(database.db, B, FIXED_NOW + TTL_MS + 1).workerId).toBe('worker-b')
  })

  it('is not trusted when its heartbeat lies far in the future, as after the clock is set back', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW + 10 * TTL_MS)
    expect(findLiveWorker(database.db, FIXED_NOW)).toBeNull()
    expect(acquireWorkerLease(database.db, B, FIXED_NOW).workerId).toBe('worker-b')
  })

  it('is replaced at once when its process no longer exists', () => {
    acquireWorkerLease(database.db, { workerId: 'worker-dead', pid: DEAD_PID }, FIXED_NOW)
    expect(findLiveWorker(database.db, FIXED_NOW + 1)).toBeNull()
    expect(acquireWorkerLease(database.db, B, FIXED_NOW + 1).workerId).toBe('worker-b')
  })

  it('stays live while renewed, and renewal fails once another worker holds it', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW)
    expect(renewWorkerLease(database.db, A.workerId, FIXED_NOW + TTL_MS)).toBe(true)
    expect(findLiveWorker(database.db, FIXED_NOW + 2 * TTL_MS)?.workerId).toBe('worker-a')
    acquireWorkerLease(database.db, B, FIXED_NOW + 3 * TTL_MS + 1)
    expect(renewWorkerLease(database.db, A.workerId, FIXED_NOW + 3 * TTL_MS + 2)).toBe(false)
  })

  it('is released only by its holder', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW)
    expect(releaseWorkerLease(database.db, B.workerId)).toBe(false)
    expect(findWorkerLease(database.db)?.workerId).toBe('worker-a')
    expect(releaseWorkerLease(database.db, A.workerId)).toBe(true)
    expect(findWorkerLease(database.db)).toBeNull()
  })

  it('honours a custom time-to-live and liveness check', () => {
    const lease = acquireWorkerLease(database.db, A, FIXED_NOW)
    expect(isLeaseLive(lease, FIXED_NOW + 11, { ttlMs: 10 })).toBe(false)
    expect(isLeaseLive(lease, FIXED_NOW + 10, { ttlMs: 10 })).toBe(true)
    expect(isLeaseLive(lease, FIXED_NOW, { isProcessAlive: () => false })).toBe(false)
    expect(isLeaseLive(null, FIXED_NOW)).toBe(false)
  })

  it('can never hold more than one row', () => {
    acquireWorkerLease(database.db, A, FIXED_NOW)
    const insertSecond = database.sqlite.prepare(
      "insert into worker_lease (id, worker_id, pid, started_at, heartbeat_at) values (2, 'x', 1, 1, 1)",
    )
    expect(() => insertSecond.run()).toThrow(/worker_lease_single_row_check/)
  })

  it('tells a running process from one that does not exist', () => {
    expect(isProcessAlive(process.pid)).toBe(true)
    expect(isProcessAlive(DEAD_PID)).toBe(false)
    // Process 1 always exists; signalling it is refused, which still means it is there.
    expect(isProcessAlive(INIT_PID)).toBe(true)
  })
})

describe('writeTransaction', () => {
  it('refuses to start inside another transaction, where it could not take the write lock', () => {
    const database = createTestDatabase()
    try {
      const nested = () => readTransaction(database.db, () => writeTransaction(database.db, () => 1))
      expect(nested).toThrow(expect.objectContaining({ code: 'nested_transaction' }))
      expect(writeTransaction(database.db, () => 1)).toBe(1)
    } finally {
      database.destroy()
    }
  })
})

describe('readTransaction', () => {
  it('reads one snapshot: a commit from another connection is not seen partway through', () => {
    const database = createTestDatabase()
    const other = openDatabase(database.filePath)
    try {
      seedDatabase(database.db, FIXED_NOW)
      const counts = readTransaction(database.db, (tx) => {
        const before = createPipelineRunRepository(tx).findRecentByCategory(1, 10).length
        startRun(other.db, 'batteries', FIXED_NOW)
        return { before, during: createPipelineRunRepository(tx).findRecentByCategory(1, 10).length }
      })
      expect(counts).toEqual({ before: 0, during: 0 })
      expect(createPipelineRunRepository(database.db).findRecentByCategory(1, 10)).toHaveLength(1)
    } finally {
      other.close()
      database.destroy()
    }
  })
})
