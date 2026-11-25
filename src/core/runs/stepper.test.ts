import { describe, expect, it } from 'vitest'
import { buildRunPlan, type PlanStep } from './plan'
import { type JobSnapshot, type RunStatus, STALL_AFTER_MS, summarizeStepper } from './stepper'

const NOW = 1_000_000
const retailers = [
  { id: 2, role: 'competitor' as const },
  { id: 1, role: 'self' as const },
]
const plan = buildRunPlan(retailers)

const job = (planIndex: number, status: JobSnapshot['status'], extra: Partial<JobSnapshot> = {}): JobSnapshot => ({
  planIndex,
  status,
  progressDone: 0,
  progressTotal: null,
  heartbeatAt: NOW,
  startedAt: NOW - 1000,
  finishedAt: status === 'succeeded' ? NOW : null,
  errorCode: null,
  errorDetail: null,
  ...extra,
})

const succeeded = (count: number) => Array.from({ length: count }, (_, index) => job(index, 'succeeded'))
const statuses = (jobs: readonly JobSnapshot[], runStatus: RunStatus = 'running') =>
  summarizeStepper({ plan, jobs, runStatus, now: NOW }).map((step) => step.status)

describe('buildRunPlan', () => {
  it('collects each retailer in turn, our own first, then runs the shared stages', () => {
    expect(plan.map((step: PlanStep) => `${step.stage}:${step.retailerId ?? '-'}`)).toEqual([
      'acquire:1',
      'extract:1',
      'normalize:1',
      'acquire:2',
      'extract:2',
      'normalize:2',
      'match:-',
      'simulate_costs:-',
      'compare:-',
      'recommend:-',
    ])
  })

  it('assigns every stage to one of the four job-backed stepper steps', () => {
    expect(plan.map((step) => step.step)).toEqual([
      ...Array.from({ length: 6 }, () => 'collect'),
      'match',
      'compare',
      'compare',
      'recommend',
    ])
  })

  it('orders several competitors by id after our own retailer', () => {
    const steps = buildRunPlan([
      { id: 9, role: 'competitor' },
      { id: 4, role: 'competitor' },
      { id: 7, role: 'self' },
    ])
    expect(steps.filter((step) => step.stage === 'acquire').map((step) => step.retailerId)).toEqual([7, 4, 9])
  })

  it('is empty when there is no retailer to collect', () => {
    expect(buildRunPlan([])).toEqual([])
  })
})

describe('summarizeStepper', () => {
  it('shows every step as not started before any job exists', () => {
    expect(statuses([], 'running')).toEqual(['not_started', 'not_started', 'not_started', 'not_started'])
  })

  it('reports queued, then running with job and task progress', () => {
    expect(statuses([job(0, 'queued')])[0]).toBe('queued')
    const [collect] = summarizeStepper({
      plan,
      jobs: [...succeeded(2), job(2, 'running', { progressDone: 3, progressTotal: 4 })],
      runStatus: 'running',
      now: NOW,
    })
    expect(collect).toMatchObject({
      key: 'collect',
      status: 'running',
      jobsDone: 2,
      jobsTotal: 6,
      currentStage: 'normalize',
      taskDone: 3,
      taskTotal: 4,
    })
  })

  it('keeps a step running in the gap between one job finishing and the next being queued', () => {
    expect(statuses(succeeded(3))).toEqual(['running', 'not_started', 'not_started', 'not_started'])
  })

  it('marks a step done only when every job behind it succeeded', () => {
    expect(statuses(succeeded(6))).toEqual(['succeeded', 'not_started', 'not_started', 'not_started'])
    expect(statuses(succeeded(8))).toEqual(['succeeded', 'succeeded', 'running', 'not_started'])
    expect(statuses(succeeded(10), 'succeeded')).toEqual(['succeeded', 'succeeded', 'succeeded', 'succeeded'])
  })

  it('counts a partial acquire as done and flags it', () => {
    const [collect] = summarizeStepper({
      plan,
      jobs: [job(0, 'partial'), ...[1, 2, 3, 4, 5].map((index) => job(index, 'succeeded'))],
      runStatus: 'running',
      now: NOW,
    })
    expect(collect).toMatchObject({ status: 'succeeded', hasWarning: true })
  })

  it('reports a failure with its code and detail, and leaves later steps untouched', () => {
    const jobs = [...succeeded(6), job(6, 'failed', { errorCode: 'max_attempts', errorDetail: 'gave up' })]
    const steps = summarizeStepper({ plan, jobs, runStatus: 'failed', now: NOW })
    expect(steps.map((step) => step.status)).toEqual(['succeeded', 'failed', 'not_started', 'not_started'])
    expect(steps[1]).toMatchObject({ errorCode: 'max_attempts', errorDetail: 'gave up' })
  })

  it('shows a blocked job as blocked, with its code, and shows cancelled', () => {
    const blocked = summarizeStepper({
      plan,
      jobs: [job(0, 'blocked', { errorCode: 'bot_check' })],
      runStatus: 'awaiting_decision',
      now: NOW,
    })
    expect(blocked[0]).toMatchObject({ status: 'blocked', errorCode: 'bot_check' })
    expect(statuses([...succeeded(1), job(1, 'cancelled')], 'cancelled')[0]).toBe('cancelled')
  })

  it('shows a cancelled or failed run as stopped, not running, in the gap between jobs', () => {
    expect(statuses(succeeded(3), 'cancelled')[0]).toBe('cancelled')
    expect(statuses(succeeded(3), 'failed')[0]).toBe('failed')
  })

  it('flags a running job whose heartbeat is too old as stalled', () => {
    const fresh = job(0, 'running', { heartbeatAt: NOW - STALL_AFTER_MS })
    const stale = job(0, 'running', { heartbeatAt: NOW - STALL_AFTER_MS - 1 })
    expect(statuses([fresh])[0]).toBe('running')
    expect(statuses([stale])[0]).toBe('stalled')
  })

  it('uses the latest attempt when a plan step has more than one job', () => {
    const jobs = [job(0, 'failed', { startedAt: NOW - 5000 }), job(0, 'succeeded', { startedAt: NOW - 100 })]
    const [collect] = summarizeStepper({ plan, jobs, runStatus: 'running', now: NOW })
    expect(collect).toMatchObject({ status: 'running', jobsDone: 1 })
  })

  it('prefers a requeued attempt that has not started over the finished one before it', () => {
    const jobs = [job(0, 'failed', { startedAt: NOW - 5000 }), job(0, 'queued', { startedAt: null, finishedAt: null })]
    expect(statuses(jobs)[0]).toBe('queued')
    expect(statuses([...jobs].reverse())[0]).toBe('queued')
  })

  it('does not call a running job stalled before its first heartbeat', () => {
    expect(statuses([job(0, 'running', { heartbeatAt: null })])[0]).toBe('running')
  })

  it('measures duration from the first start to the last finish, or to now while running', () => {
    const done = [
      job(6, 'succeeded', { startedAt: NOW - 9000, finishedAt: NOW - 4000 }),
      ...succeeded(6),
    ]
    expect(summarizeStepper({ plan, jobs: done, runStatus: 'running', now: NOW })[1].durationMs).toBe(5000)
    const running = [job(0, 'running', { startedAt: NOW - 2500 })]
    expect(summarizeStepper({ plan, jobs: running, runStatus: 'running', now: NOW })[0].durationMs).toBe(2500)
    expect(summarizeStepper({ plan, jobs: [], runStatus: 'running', now: NOW })[0].durationMs).toBeNull()
  })
})
