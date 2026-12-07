import { setTimeout as delay } from 'node:timers/promises'
import { JOB_STAGES } from '@/core/runs/plan'
import type { StageHandler, StageHandlers } from './stage'

/**
 * A placeholder stage: it does no work, only ticks, so the job runner, the
 * run state machine and the dashboard stepper can be exercised end to end
 * before the real stages exist. Each real stage replaces its entry in
 * `createNoopHandlers` as it is built (P0.3 onward).
 */

export type NoopStageOptions = Readonly<{
  ticks: number
  tickMs: number
  sleep?: (ms: number) => Promise<unknown>
}>

export function createNoopStage(options: NoopStageOptions): StageHandler {
  const sleep = options.sleep ?? ((ms: number) => delay(ms))
  return async (context) => {
    context.reportProgress(0, options.ticks)
    for (let tick = 1; tick <= options.ticks; tick += 1) {
      context.checkpoint()
      await sleep(options.tickMs)
      context.reportProgress(tick, options.ticks)
    }
    return { status: 'succeeded', stats: { ticks: options.ticks } }
  }
}

export function createNoopHandlers(options: NoopStageOptions): StageHandlers {
  const handler = createNoopStage(options)
  return Object.freeze(
    Object.fromEntries(JOB_STAGES.map((stage) => [stage, handler])) as Record<(typeof JOB_STAGES)[number], StageHandler>,
  )
}
