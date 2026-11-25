import type { Metadata } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { Suspense } from 'react'
import { NavLinks, NavLinksFallback } from '@/components/nav-links'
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
  description: "Competitive price monitoring: batteries, Lowe's against The Home Depot",
}

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col md:flex-row">
        <aside className="shrink-0 border-b bg-sidebar p-4 md:w-56 md:border-r md:border-b-0">
          <p className="mb-4 px-3 text-sm font-semibold tracking-tight">Pricing Intelligence</p>
          <nav aria-label="Main">
            <Suspense fallback={<NavLinksFallback />}>
              <NavLinks />
            </Suspense>
          </nav>
        </aside>
        <main className="min-w-0 flex-1 px-6 py-8 md:px-10">
          <div className="mx-auto w-full max-w-5xl">{children}</div>
        </main>
      </body>
    </html>
  )
}
