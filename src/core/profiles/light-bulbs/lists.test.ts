import { describe, expect, it } from 'vitest'
import { distinct, onlyValue } from './lists'

describe('list helpers', () => {
  it('keeps each value once, in the order first seen', () => {
    expect(distinct(['2700k', '5000k', '2700k'])).toEqual(['2700k', '5000k'])
  })

  it('gives the only value of a list, and nothing for none or several', () => {
    expect(onlyValue(['60w'])).toBe('60w')
    expect(onlyValue([])).toBeNull()
    expect(onlyValue(['60w', '75w'])).toBeNull()
  })
})
