import { describe, expect, it } from 'vitest'
import { DEFAULTS } from './defaults'

describe('DEFAULTS', () => {
  it("leaves a collect job room for one last call, with every retry, before the worker's hard limit", () => {
    const { serpApi, worker } = DEFAULTS
    const attempts = serpApi.transientRetries + 1
    // A retailer may ask for a slower pace, up to the cap; the gap before a call and the first retry wait both follow it.
    // Each retry waits twice as long as the one before.
    const retryWaits = serpApi.maxPacingDelayMs * (2 ** serpApi.transientRetries - 1)
    const lastCall = serpApi.maxPacingDelayMs + attempts * serpApi.requestTimeoutMs + retryWaits
    expect(serpApi.softJobLimitMs + lastCall + worker.stageExitGraceMs).toBeLessThan(worker.jobTimeoutMs)
  })
})
