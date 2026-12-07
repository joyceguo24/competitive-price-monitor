import { describe, expect, it } from 'vitest'
import { sum } from './sum'

describe('sum', () => {
  it('adds the numbers of a list, and gives zero for an empty one', () => {
    expect(sum([1_000, -250, 3])).toBe(753)
    expect(sum([])).toBe(0)
  })
})
