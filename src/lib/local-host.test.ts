import { describe, expect, it } from 'vitest'
import { isLocalHost } from './local-host'

describe('isLocalHost', () => {
  it.each(['127.0.0.1', '127.0.0.1:3000', 'localhost', 'localhost:3210', 'LOCALHOST:3000', '[::1]', '[::1]:3000'])(
    'accepts %s',
    (host) => {
      expect(isLocalHost(host)).toBe(true)
    },
  )

  it.each([
    'evil.example',
    'evil.example:3000',
    '127.0.0.1.evil.example',
    'localhost.evil.example:3000',
    'evil.example@127.0.0.1',
    '127.0.0.1/evil',
    '192.168.1.20:3000',
    '0.0.0.0:3000',
    'localhost.',
    '[::1',
    ':3000',
    '',
    ' 127.0.0.1',
  ])('rejects %j', (host) => {
    expect(isLocalHost(host)).toBe(false)
  })

  it('rejects a missing header', () => {
    expect(isLocalHost(null)).toBe(false)
    expect(isLocalHost(undefined)).toBe(false)
  })
})
