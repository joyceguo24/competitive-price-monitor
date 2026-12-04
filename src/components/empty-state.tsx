import { ArrowRight } from 'lucide-react'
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
  /** The Pipeline page of the category this page shows, where that step is run for it. */
  pipelineHref: string
}>

/** A real empty state: says what is missing, which pipeline step provides it, and where to go to run it. */
export function EmptyState({ title, description, step, pipelineHref }: EmptyStateProps) {
  return (
    <section className={cn(cardClass, 'border-t-[3px] border-t-navy px-4 py-5')}>
      <h2 className="text-base font-semibold">{title}</h2>
      <p className="mt-1 max-w-xl text-sm text-pretty text-muted-foreground">{description}</p>
      <p className="mt-3 text-sm">
        Filled by the <strong className="font-semibold">{step}</strong> step.
      </p>
      <Link href={pipelineHref} className={cn(buttonVariants({ variant: 'outline' }), 'mt-4')}>
        Go to the pipeline
        <ArrowRight aria-hidden="true" data-icon="inline-end" />
      </Link>
    </section>
  )
}
