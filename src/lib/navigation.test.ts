import { describe, expect, it } from 'vitest'
import { isActiveRoute, NAV_GROUPS, NAV_ITEMS } from './navigation'

describe('the main navigation', () => {
  it('keeps the seven pages in the order a run fills them', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual(['Pipeline', 'Categories', 'Products', 'Matches', 'Compare', 'Recommendations', 'Settings'])
  })

  it('groups every page exactly once, in the same order', () => {
    const grouped = NAV_GROUPS.flatMap((group) => group.items)
    expect(grouped).toEqual(NAV_ITEMS)
    expect(NAV_GROUPS.map((group) => group.label)).toEqual(['Run', 'Data', 'Pricing', 'Setup'])
  })

  it('marks a page and the pages under it, and the pipeline only on its own address', () => {
    expect(isActiveRoute('/matches', '/matches/golden')).toBe(true)
    expect(isActiveRoute('/matches', '/matchesx')).toBe(false)
    expect(isActiveRoute('/', '/')).toBe(true)
    expect(isActiveRoute('/', '/runs/4')).toBe(false)
  })
})
