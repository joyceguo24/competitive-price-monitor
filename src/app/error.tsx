'use client'

import { Button } from '@/components/ui/button'

/** The dashboard's error boundary. Details stay in the server log; the page offers a retry. */
export default function ErrorPage({ retry }: Readonly<{ error: unknown; retry: () => void }>) {
  return (
    <section role="alert" className="rounded-lg border border-destructive/40 p-6">
      <h1 className="text-lg font-medium">This page could not be loaded</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Something failed while reading the data. The terminal running the app has the details.
      </p>
      <Button className="mt-4" variant="outline" onClick={() => retry()}>
        Try again
      </Button>
    </section>
  )
}
