import { describe, expect, it } from 'vitest'
import { formatDateTime, formatDuration } from './format'
import { isActiveRoute, NAV_ITEMS } from './navigation'

describe('formatDuration', () => {
  it('formats seconds, minutes and hours', () => {
    expect(formatDuration(0)).toBe('under 1s')
    expect(formatDuration(999)).toBe('under 1s')
    expect(formatDuration(1_000)).toBe('1s')
    expect(formatDuration(8_999)).toBe('8s')
    expect(formatDuration(125_000)).toBe('2m 05s')
    expect(formatDuration(3_780_000)).toBe('1h 03m')
  })

  it('returns null when there is no usable duration', () => {
    expect(formatDuration(null)).toBeNull()
    expect(formatDuration(-1)).toBeNull()
    expect(formatDuration(Number.NaN)).toBeNull()
  })
})

describe('formatDateTime', () => {
  it('renders a date and a time in one fixed locale', () => {
    expect(formatDateTime(Date.UTC(2026, 10, 24, 17, 5))).toMatch(/^Nov 2\d, 2026, \d{1,2}:05\s?[AP]M$/)
  })
})

describe('navigation', () => {
  it('has the seven dashboard routes, each once', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/',
      '/categories',
      '/products',
      '/matches',
      '/compare',
      '/recommendations',
      '/settings',
    ])
  })

  it('marks a route active for itself and its sub-pages only', () => {
    expect(isActiveRoute('/', '/')).toBe(true)
    expect(isActiveRoute('/', '/products')).toBe(false)
    expect(isActiveRoute('/products', '/products')).toBe(true)
    expect(isActiveRoute('/products', '/products/12')).toBe(true)
    expect(isActiveRoute('/compare', '/compare-old')).toBe(false)
  })
})
