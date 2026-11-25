import { describe, expect, it } from 'vitest'
import { apiFailure, apiSuccess } from './api-response'

describe('api responses', () => {
  it('wraps data in the success envelope and forbids caching', async () => {
    const response = apiSuccess({ count: 2 })
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ success: true, data: { count: 2 } })
  })

  it('wraps a failure with its status and message only', async () => {
    const response = apiFailure('Not found', 404)
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(await response.json()).toEqual({ success: false, error: 'Not found' })
  })
})
