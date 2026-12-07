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

  it("leaves a job that reads a site directly room for one last request, at the slowest pace allowed, before the worker's hard limit", () => {
    const { direct, serpApi, worker } = DEFAULTS
    // A direct request is never retried; the longest gap before it is the longest crawl delay kept, or a retailer's slowest pace.
    const lastRequest = Math.max(direct.maxCrawlDelayMs, serpApi.maxPacingDelayMs) + direct.requestTimeoutMs
    expect(direct.softJobLimitMs + lastRequest + worker.stageExitGraceMs).toBeLessThan(worker.jobTimeoutMs)
    expect(direct.minDelayMs).toBeLessThanOrEqual(serpApi.maxPacingDelayMs)
  })
})
