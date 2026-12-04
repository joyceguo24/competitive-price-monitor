/** The dashboard's routes, in menu order: one per pipeline concern (design doc 13). */
export const NAV_ITEMS = [
  { href: '/', label: 'Pipeline' },
  { href: '/categories', label: 'Categories' },
  { href: '/products', label: 'Products' },
  { href: '/matches', label: 'Matches' },
  { href: '/compare', label: 'Compare' },
  { href: '/recommendations', label: 'Recommendations' },
  { href: '/settings', label: 'Settings' },
] as const

export type NavItem = (typeof NAV_ITEMS)[number]
export type NavHref = NavItem['href']

const pick = (...hrefs: readonly NavHref[]): readonly NavItem[] => NAV_ITEMS.filter((item) => hrefs.includes(item.href))

/** The menu's sections: running the pipeline, the data it collects, what it concludes, and how it is set up. */
export const NAV_GROUPS: readonly Readonly<{ label: string; items: readonly NavItem[] }>[] = [
  { label: 'Run', items: pick('/') },
  { label: 'Data', items: pick('/categories', '/products', '/matches') },
  { label: 'Pricing', items: pick('/compare', '/recommendations') },
  { label: 'Setup', items: pick('/settings') },
]

export function isActiveRoute(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)
}
