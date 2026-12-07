'use client'

import { RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Callout } from '@/components/ui/callout'

/** The dashboard's error boundary. Details stay in the server log; the page offers a retry. */
export default function ErrorPage({ retry }: Readonly<{ error: unknown; retry: () => void }>) {
  return (
    <section role="alert" className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold tracking-tight">This page could not be loaded</h1>
      <Callout tone="danger">
        <p>Something failed while reading the data. The terminal running the app has the details. Try again, and if it keeps failing, check that terminal.</p>
      </Callout>
      <div>
        <Button variant="outline" onClick={() => retry()}>
          <RotateCcw aria-hidden="true" data-icon="inline-start" />
          Try again
        </Button>
      </div>
    </section>
  )
}
