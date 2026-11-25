/** The dashboard's routes, in sidebar order: one per pipeline concern (design doc 13). */
export const NAV_ITEMS = [
  { href: '/', label: 'Pipeline' },
  { href: '/categories', label: 'Categories' },
  { href: '/products', label: 'Products' },
  { href: '/matches', label: 'Matches' },
  { href: '/compare', label: 'Compare' },
  { href: '/recommendations', label: 'Recommendations' },
  { href: '/settings', label: 'Settings' },
] as const

export type NavHref = (typeof NAV_ITEMS)[number]['href']

export function isActiveRoute(href: string, pathname: string): boolean {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)
}
