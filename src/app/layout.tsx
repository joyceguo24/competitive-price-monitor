import type { Metadata, Viewport } from 'next'
import { Public_Sans } from 'next/font/google'
import { Suspense } from 'react'
import { MobileNav, MobileNavFallback } from '@/components/mobile-nav'
import { Brand, NavLinks, NavLinksFallback } from '@/components/nav-links'
import { SkipLink } from '@/components/skip-link'
import './globals.css'

/**
 * A Franklin Gothic, the grotesque of the reference screens. Public Sans is drawn from Libre Franklin and,
 * unlike it, has figures of one width (`tabular-nums`), so prices line up digit by digit in a column.
 */
const publicSans = Public_Sans({
  variable: '--font-public-sans',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: { default: 'Competitive Price Monitor', template: '%s · Competitive Price Monitor' },
  description: 'Competitive price monitoring: our battery prices against The Home Depot',
}

/** The browser's own bar takes the colour of the top bar: the navy token in globals.css, as hex. */
export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#163153',
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${publicSans.variable} h-full antialiased`}>
      <body className="min-h-full">
        <SkipLink />
        <header className="sticky top-0 z-30 bg-navy text-navy-foreground">
          <div className="mx-auto flex h-12 w-full max-w-[96rem] items-stretch gap-6 px-4 sm:px-6 lg:px-8">
            <Brand />
            <nav aria-label="Main" className="hidden min-w-0 flex-1 lg:flex">
              <Suspense fallback={<NavLinksFallback />}>
                <NavLinks />
              </Suspense>
            </nav>
            <div className="ml-auto flex items-center lg:hidden">
              <Suspense fallback={<MobileNavFallback />}>
                <MobileNav />
              </Suspense>
            </div>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="focus-visible:outline-none">
          <div className="mx-auto w-full max-w-[96rem] px-4 pt-6 pb-16 sm:px-6 lg:px-8">{children}</div>
        </main>
      </body>
    </html>
  )
}
