import { ArrowRight, Inbox } from 'lucide-react'
import Link from 'next/link'
import { buttonVariants } from '@/components/ui/button'
import { cardClass } from '@/components/ui/card'
import { cn } from '@/lib/utils'

type EmptyStateProps = Readonly<{
  title: string
  /** What will fill this page, naming the pipeline step that does it. */
  description: string
  /** The pipeline step that fills this page. */
  step: string
}>

/** A real empty state: says what is missing, which pipeline step provides it, and where to go to run it. */
export function EmptyState({ title, description, step }: EmptyStateProps) {
  return (
    <section className={cn(cardClass, 'flex flex-col items-center px-6 py-12 text-center')}>
      <span aria-hidden="true" className="mb-4 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
        <Inbox className="size-6" />
      </span>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mx-auto mt-1 max-w-md text-sm text-pretty text-muted-foreground">{description}</p>
      <p className="mt-4 text-sm">
        Filled by the <strong className="font-semibold">{step}</strong> step.
      </p>
      <Link href="/" className={cn(buttonVariants({ variant: 'outline' }), 'mt-4')}>
        Go to the pipeline
        <ArrowRight aria-hidden="true" data-icon="inline-end" />
      </Link>
    </section>
  )
}
