import { describe, expect, it } from 'vitest'
import { parsePipelineView, pipelineHref } from './search-params'

describe('pipeline page address', () => {
  it('starts on the default category, and reads the one named', () => {
    expect(parsePipelineView({})).toEqual({})
    expect(parsePipelineView({ category: 'trash-bags' })).toEqual({ category: 'trash-bags' })
    expect(parsePipelineView({ category: ['power-tools', 'batteries'] })).toEqual({ category: 'power-tools' })
  })

  it('ignores a category that is not a slug, never passing it on', () => {
    expect(parsePipelineView({ category: 'Not Valid' })).toEqual({})
    expect(parsePipelineView({ category: "batteries'--" })).toEqual({})
    expect(parsePipelineView({ run: '3' })).toEqual({})
  })

  it('writes an address that reads back the same, leaving out the default', () => {
    expect(pipelineHref(undefined)).toBe('/')
    expect(pipelineHref('light-bulbs')).toBe('/?category=light-bulbs')
    expect(parsePipelineView(Object.fromEntries(new URL(pipelineHref('light-bulbs'), 'http://localhost').searchParams))).toEqual({ category: 'light-bulbs' })
  })
})
