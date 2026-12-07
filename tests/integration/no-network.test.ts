import { describe, expect, it } from 'vitest'
import { createDirectSource } from '@/acquire/direct-source'
import { SourceError } from '@/acquire/source'

describe('the tests themselves', () => {
  it('cannot reach the network: the global fetch refuses, so a live source given no stand-in fails before any call', async () => {
    await expect(fetch('https://www.fleetfarm.com/robots.txt')).rejects.toThrow('A test tried to reach the network')
    const live = createDirectSource({ allowedHosts: ['www.fleetfarm.com'], userAgent: 'price-research-check/0.1', timeoutMs: 1_000, maxResponseBytes: 1_000, maxRedirects: 0 })
    await expect(live.fetch({ url: 'https://www.fleetfarm.com/robots.txt' }, new AbortController().signal)).rejects.toBeInstanceOf(SourceError)
  })
})
