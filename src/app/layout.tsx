import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { Suspense } from 'react'
import { MobileNav, MobileNavFallback } from '@/components/mobile-nav'
import { Brand, NavLinks, NavLinksFallback } from '@/components/nav-links'
import { SkipLink } from '@/components/skip-link'
import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: { default: 'Pricing Intelligence', template: '%s · Pricing Intelligence' },
  description: 'Competitive price monitoring: our battery prices against The Home Depot',
}

/** The browser's own bar takes the colour of the top of the page: the sidebar tokens in globals.css, as hex. */
export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0d111b' },
  ],
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full">
        <SkipLink />
        <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_minmax(0,1fr)]">
          <aside className="sticky top-0 hidden h-dvh flex-col gap-6 overflow-y-auto border-r bg-sidebar px-3 py-4 lg:flex">
            <Brand />
            <nav aria-label="Main">
              <Suspense fallback={<NavLinksFallback />}>
                <NavLinks />
              </Suspense>
            </nav>
          </aside>
          <div className="min-w-0">
            <Suspense fallback={<MobileNavFallback />}>
              <MobileNav />
            </Suspense>
            <main id="main" tabIndex={-1} className="px-4 py-6 focus-visible:outline-none sm:px-6 lg:px-10 lg:py-8">
              <div className="mx-auto w-full max-w-7xl">{children}</div>
            </main>
          </div>
        </div>
      </body>
    </html>
  )
}
