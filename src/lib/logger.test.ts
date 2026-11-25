import { describe, expect, it } from 'vitest'
import { describeError, redactSecrets } from './logger'

describe('redactSecrets', () => {
  it('removes a key passed as a URL parameter, whatever its name is cased as', () => {
    const text = 'GET https://example.test/search?engine=x&api_key=abc123&q=aa failed; Token=zzz'
    expect(redactSecrets(text, {})).toBe('GET https://example.test/search?engine=x&api_key=[redacted]&q=aa failed; Token=[redacted]')
  })

  it('removes the value of a configured secret wherever it appears', () => {
    const env = { SERPAPI_KEY: ' s3cret-value ', ANTHROPIC_API_KEY: '' }
    expect(redactSecrets('Bearer s3cret-value was refused (s3cret-value)', env)).toBe(
      'Bearer [redacted] was refused ([redacted])',
    )
  })

  it('leaves ordinary text alone', () => {
    expect(redactSecrets('store 6891 returned 12 products', {})).toBe('store 6891 returned 12 products')
  })
})

describe('describeError', () => {
  it('never repeats a key that an error message quotes', () => {
    const error = new TypeError('fetch failed for https://example.test/?api_key=abc123')
    expect(describeError(error)).toBe('TypeError: fetch failed for https://example.test/?api_key=[redacted]')
  })
})
