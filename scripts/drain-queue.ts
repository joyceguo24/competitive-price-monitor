import type { AppEnv } from '@/config/env'
import { DEFAULTS } from '@/config/defaults'
import type { DatabaseHandle } from '@/db/connection'
import { DbError } from '@/db/errors'
import { createLogger } from '@/lib/logger'
import { createStageHandlers } from '@/pipeline/stages/handlers'
import { runWorker } from '@/pipeline/worker'
import { shutdownSignal } from './run-script'

/** `worked`: this process did the work. `left_to_worker`: the long-lived worker is running and will do it. */
export type DrainOutcome = 'worked' | 'left_to_worker'

/**
 * Works through what is queued, then returns: everything, or with
 * `onlyJobIds` those jobs and nothing else. If the long-lived worker already
 * holds the lease, the queued work is left to it.
 */
export async function drainQueue(handle: DatabaseHandle, env: AppEnv, onlyJobIds?: readonly number[]): Promise<DrainOutcome> {
  const log = createLogger((line) => process.stderr.write(line))
  try {
    await runWorker({
      db: handle.db,
      handlers: createStageHandlers({ db: handle.db, env, log }),
      mode: 'drain',
      signal: shutdownSignal(),
      pollIntervalMs: DEFAULTS.worker.pollIntervalMs,
      heartbeatIntervalMs: DEFAULTS.worker.heartbeatIntervalMs,
      jobTimeoutMs: DEFAULTS.worker.jobTimeoutMs,
      stageExitGraceMs: DEFAULTS.worker.stageExitGraceMs,
      onlyJobIds,
      log,
    })
    return 'worked'
  } catch (error) {
    if (error instanceof DbError && error.code === 'worker_already_running') return 'left_to_worker'
    throw error
  }
}
