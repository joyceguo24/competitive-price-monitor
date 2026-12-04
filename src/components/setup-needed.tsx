import { Callout } from '@/components/ui/callout'
import { PageSkeleton } from '@/components/ui/skeleton'

/** Shown when the database is missing or behind the code. */
export function SetupNeeded() {
  return (
    <Callout tone="danger" role="alert" title="The database is not set up">
      <p>
        Run <code translate="no" className="rounded bg-card/70 px-1 py-0.5 font-mono text-[0.8125rem]">npm run setup</code> in the project folder, then reload this page.
      </p>
    </Callout>
  )
}

/** The page's place while its data loads. `label` says what is loading, and ends with an ellipsis. */
export function LoadingNote({ label }: Readonly<{ label: string }>) {
  return <PageSkeleton label={label} />
}
