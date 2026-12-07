import { describe, expect, it } from 'vitest'
import { chunksOf, IDS_PER_QUERY } from './chunks'

describe('chunksOf', () => {
  it('cuts a list into consecutive pieces of at most the size asked for, losing nothing', () => {
    expect(chunksOf([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunksOf([1, 2], 2)).toEqual([[1, 2]])
    expect(chunksOf([], 2)).toEqual([])
  })

  it('keeps a list of ids under what one SQLite statement may carry', () => {
    const ids = Array.from({ length: IDS_PER_QUERY * 2 + 1 }, (_, index) => index)
    expect(chunksOf(ids, IDS_PER_QUERY).map((chunk) => chunk.length)).toEqual([IDS_PER_QUERY, IDS_PER_QUERY, 1])
    expect(chunksOf(ids, IDS_PER_QUERY).flat()).toEqual(ids)
  })
})
