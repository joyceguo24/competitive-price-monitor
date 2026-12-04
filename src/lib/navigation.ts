/** The dashboard's routes, in sidebar order: one per pipeline concern (design doc 13). */
export const NAV_ITEMS = [
  { href: '/', label: 'Pipeline', icon: 'pipeline' },
  { href: '/categories', label: 'Categories', icon: 'categories' },
  { href: '/products', label: 'Products', icon: 'products' },
  { href: '/matches', label: 'Matches', icon: 'matches' },
  { href: '/compare', label: 'Compare', icon: 'compare' },
  { href: '/recommendations', label: 'Recommendations', icon: 'recommendations' },
  { href: '/settings', label: 'Settings', icon: 'settings' },
] as const

export type NavItem = (typeof NAV_ITEMS)[number]
export type NavHref = NavItem['href']
export type NavIcon = NavItem['icon']

const pick = (...hrefs: readonly NavHref[]): readonly NavItem[] => NAV_ITEMS.filter((item) => hrefs.includes(item.href))

/** The sidebar's sections: running the pipeline, the data it collects, what it concludes, and how it is set up. */
export const NAV_GROUPS: readonly Readonly<{ label: string; items: readonly NavItem[] }>[] = [
  { label: 'Run', items: pick('/') },
  { label: 'Data', items: pick('/categories', '/products', '/matches') },
  { label: 'Pricing', items: pick('/compare', '/recommendations') },
  { label: 'Setup', items: pick('/settings') },
]

export function isActiveRoute(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)
}
