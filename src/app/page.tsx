import { Suspense } from 'react'
import { FoundationStatus } from './foundation-status'

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-12">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Pricing Intelligence</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Batteries: Lowe&apos;s against The Home Depot. The reference data below is loaded; pipeline runs arrive with
          the next build step.
        </p>
      </header>
      <Suspense fallback={<p className="text-sm text-muted-foreground">Loading reference data</p>}>
        <FoundationStatus />
      </Suspense>
    </main>
  )
}
