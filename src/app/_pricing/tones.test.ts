import { describe, expect, it } from 'vitest'
import { effectTone } from './tones'

describe('the colour of a money effect', () => {
  it('is a gain above nothing, a loss below it, and quiet at nothing', () => {
    expect(effectTone(1)).toBe('text-success-text')
    expect(effectTone(-3_172)).toBe('text-danger-text')
    expect(effectTone(0)).toBe('text-muted-foreground')
  })
})
