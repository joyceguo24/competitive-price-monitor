import { describe, expect, it } from 'vitest'
import { RUN_STATUSES } from '@/core/runs/stepper'
import { RUN_TONES, STEP_TONES, stepProgress } from './tones'

describe('the colour of a run and of a step', () => {
  it('gives every state of a run a tone, and keeps red for a failure', () => {
    expect(RUN_STATUSES.map((status) => RUN_TONES[status])).toEqual(['info', 'warning', 'success', 'danger', 'neutral'])
  })

  it('marks a step that is working as information, a stalled or blocked one as a warning, and a failed one as danger', () => {
    expect(STEP_TONES.running).toBe('info')
    expect(STEP_TONES.queued).toBe('info')
    expect(STEP_TONES.stalled).toBe('warning')
    expect(STEP_TONES.blocked).toBe('warning')
    expect(STEP_TONES.failed).toBe('danger')
    expect(STEP_TONES.succeeded).toBe('success')
    expect(STEP_TONES.not_started).toBe('neutral')
    expect(STEP_TONES.cancelled).toBe('neutral')
  })
})

describe('how far a step has gone', () => {
  it('counts the finished jobs, and the tasks of the job in hand as a part of one job', () => {
    expect(stepProgress({ jobsDone: 2, jobsTotal: 6, taskDone: 0, taskTotal: null })).toEqual({ done: 2, total: 6 })
    expect(stepProgress({ jobsDone: 2, jobsTotal: 6, taskDone: 5, taskTotal: 10 })).toEqual({ done: 2.5, total: 6 })
  })

  it('never runs past the whole, and is nothing for a step with no work', () => {
    expect(stepProgress({ jobsDone: 6, jobsTotal: 6, taskDone: 9, taskTotal: 3 })).toEqual({ done: 6, total: 6 })
    expect(stepProgress({ jobsDone: 0, jobsTotal: 0, taskDone: 0, taskTotal: null })).toEqual({ done: 0, total: 0 })
  })
})
