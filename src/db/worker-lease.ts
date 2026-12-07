import { eq } from 'drizzle-orm'
import { DEFAULTS } from '@/config/defaults'
import { type Db, type Executor, writeTransaction } from './connection'
import { DbError } from './errors'
import { workerLease } from './schema'

/**
 * The single-worker guarantee (design doc 12.3). Job recovery relies on it:
 * with one worker, any job still marked running when a worker starts must be
 * an orphan.
 *
 * The lease is one database row taken inside a write transaction. SQLite
 * allows one writer at a time, so two workers starting together cannot both
 * take it. A lease is live while its holder renews it and its process exists;
 * a crashed worker's lease therefore expires on its own, even if the
 * operating system reuses the process number.
 */

const LEASE_ROW_ID = 1

export type WorkerLease = Readonly<{ workerId: string; pid: number; startedAt: number; heartbeatAt: number }>

export type LivenessOptions = Readonly<{
  ttlMs?: number
  isProcessAlive?: (pid: number) => boolean
}>

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function findWorkerLease(executor: Executor): WorkerLease | null {
  const row = executor.select().from(workerLease).where(eq(workerLease.id, LEASE_ROW_ID)).get()
  if (row === undefined) return null
  return { workerId: row.workerId, pid: row.pid, startedAt: row.startedAt, heartbeatAt: row.heartbeatAt }
}

export function isLeaseLive(lease: WorkerLease | null, now: number, options: LivenessOptions = {}): lease is WorkerLease {
  if (lease === null) return false
  const ttlMs = options.ttlMs ?? DEFAULTS.worker.leaseTtlMs
  const isAlive = options.isProcessAlive ?? isProcessAlive
  // A heartbeat far in the future (the clock was set back) is as untrustworthy as an old one.
  return Math.abs(now - lease.heartbeatAt) <= ttlMs && isAlive(lease.pid)
}

/** The worker that currently holds a live lease, or null. */
export function findLiveWorker(executor: Executor, now: number, options: LivenessOptions = {}): WorkerLease | null {
  const lease = findWorkerLease(executor)
  return isLeaseLive(lease, now, options) ? lease : null
}

/**
 * Takes the lease for a worker. Throws `worker_already_running` when another
 * worker holds a live one; an expired or abandoned lease is replaced.
 */
export function acquireWorkerLease(
  db: Db,
  worker: Readonly<{ workerId: string; pid: number }>,
  now: number,
  options: LivenessOptions = {},
): WorkerLease {
  return writeTransaction(db, (tx) => {
    const holder = findLiveWorker(tx, now, options)
    if (holder !== null && holder.workerId !== worker.workerId) {
      throw new DbError('worker_already_running', `A worker is already running (process ${holder.pid})`)
    }
    const lease = { workerId: worker.workerId, pid: worker.pid, startedAt: now, heartbeatAt: now }
    tx.insert(workerLease)
      .values({ id: LEASE_ROW_ID, ...lease })
      .onConflictDoUpdate({ target: workerLease.id, set: lease })
      .run()
    return lease
  })
}

/** Returns false when the lease now belongs to another worker: the caller must stop. */
export function renewWorkerLease(db: Db, workerId: string, now: number): boolean {
  return db.update(workerLease).set({ heartbeatAt: now }).where(eq(workerLease.workerId, workerId)).run().changes === 1
}

/** Gives the lease up on a clean stop. Another worker's lease is never touched. */
export function releaseWorkerLease(db: Db, workerId: string): boolean {
  return db.delete(workerLease).where(eq(workerLease.workerId, workerId)).run().changes === 1
}
