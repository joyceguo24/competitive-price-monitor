import Link from 'next/link'

type EmptyStateProps = Readonly<{
  title: string
  /** What will fill this page, naming the pipeline step that does it. */
  description: string
  /** The pipeline step that fills this page. */
  step: string
}>

/** A real empty state: says what is missing and which pipeline step provides it. */
export function EmptyState({ title, description, step }: EmptyStateProps) {
  return (
    <section className="rounded-lg border border-dashed p-8 text-center">
      <h2 className="text-base font-medium">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>
      <p className="mt-4 text-sm">
        Filled by the <strong className="font-medium">{step}</strong> step.{' '}
        <Link href="/" className="underline underline-offset-4">
          Go to the pipeline
        </Link>
      </p>
    </section>
  )
}
