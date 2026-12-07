import { describe, expect, it } from 'vitest'
import { candidate, resolve } from './resolve'

describe('resolve', () => {
  it('keeps the first stated value and records the first later one that differs', () => {
    expect(resolve([candidate('kit', 'spec_table'), candidate('kit', 'title'), candidate('tool_only', 'model_decode')], 'unknown')).toEqual({
      value: 'kit',
      source: 'spec_table',
      conflict: { value: 'tool_only', source: 'model_decode' },
    })
    expect(resolve([candidate<string>(null, 'spec_table'), candidate('kit', 'title')], 'unknown')).toEqual({ value: 'kit', source: 'title', conflict: null })
  })

  it('gives the unknown value when no source states one', () => {
    expect(resolve([candidate<string>(null, 'title')], 'unknown')).toEqual({ value: 'unknown', source: 'none', conflict: null })
    expect(resolve<number | null>([], null)).toEqual({ value: null, source: 'none', conflict: null })
  })
})
