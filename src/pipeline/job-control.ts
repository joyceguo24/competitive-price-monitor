import { StageInterrupt, type StageInterruptReason } from './stage'

/**
 * Lets the runner stop a stage from the outside. `interrupted` rejects when
 * that happens, so the runner can stop waiting even for a stage that is stuck
 * in a call that never returns.
 */
export type JobControl = Readonly<{
  signal: AbortSignal
  interrupted: Promise<never>
  /** The first reason wins; later calls change nothing. */
  interrupt: (reason: StageInterruptReason) => void
  /** The interrupt in force, or null. */
  pending: () => StageInterrupt | null
}>

export function createJobControl(): JobControl {
  const controller = new AbortController()
  const { signal } = controller
  const interrupted = new Promise<never>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  })
  // The runner observes this through a race; when the stage wins that race,
  // nothing else is listening, and the rejection must not count as unhandled.
  interrupted.catch(() => undefined)
  return Object.freeze({
    signal,
    interrupted,
    interrupt: (reason: StageInterruptReason) => {
      if (!signal.aborted) controller.abort(new StageInterrupt(reason))
    },
    pending: () => (signal.reason instanceof StageInterrupt ? signal.reason : null),
  })
}
