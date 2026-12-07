import { describe, expect, it } from 'vitest'
import { mapWithLimit } from './pool'

describe('mapWithLimit', () => {
  it('keeps the order of the items and never runs more than the limit at once', async () => {
    let running = 0
    let most = 0
    const result = await mapWithLimit([30, 5, 20, 1, 10], 2, async (ms, index) => {
      running += 1
      most = Math.max(most, running)
      await new Promise((resolve) => setTimeout(resolve, ms))
      running -= 1
      return `${index}:${ms}`
    })
    expect(result).toEqual(['0:30', '1:5', '2:20', '3:1', '4:10'])
    expect(most).toBe(2)
  })

  it('handles no items, and a limit below one or above the number of items', async () => {
    expect(await mapWithLimit([], 3, async () => 1)).toEqual([])
    expect(await mapWithLimit([1, 2], 0, async (item) => item * 2)).toEqual([2, 4])
    expect(await mapWithLimit([1, 2], 10, async (item) => item * 2)).toEqual([2, 4])
  })

  it('rejects when a call throws, and starts nothing after it', async () => {
    const started: number[] = []
    const attempt = mapWithLimit([1, 2, 3, 4], 1, async (item) => {
      started.push(item)
      if (item === 2) throw new Error('no')
      return item
    })
    await expect(attempt).rejects.toThrow('no')
    expect(started).toEqual([1, 2])
  })

  it('starts nothing after a failure with several in flight, and lets those in flight finish', async () => {
    const started: number[] = []
    const finished: number[] = []
    const attempt = mapWithLimit([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
      started.push(item)
      await new Promise((resolve) => setTimeout(resolve, item === 1 ? 1 : 15))
      if (item === 1) throw new Error('no')
      finished.push(item)
      return item
    })
    await expect(attempt).rejects.toThrow('no')
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(started).toEqual([1, 2, 3])
    expect(finished).toEqual([2, 3])
  })
})
