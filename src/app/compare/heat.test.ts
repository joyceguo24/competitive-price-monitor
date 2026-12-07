import { describe, expect, it } from 'vitest'
import { HIGHER, LOWER, shadePair } from './heat'

describe('the shading of a pair of prices', () => {
  it('shades the higher deep blue and the lower pale blue, and neither when they are equal or one is missing', () => {
    expect(shadePair(2_049, 1_823)).toEqual({ left: HIGHER, right: LOWER })
    expect(shadePair(999, 1_000)).toEqual({ left: LOWER, right: HIGHER })
    expect(shadePair(1_000, 1_000)).toEqual({ left: '', right: '' })
    expect(shadePair(null, 1_000)).toEqual({ left: '', right: '' })
  })
})
