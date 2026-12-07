import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** The surface every panel of the dashboard sits on: white, a hairline edge, square corners and no shadow. */
export const cardClass = 'border border-border bg-card text-card-foreground'

type Surface = 'div' | 'section' | 'article'

type CardProps = ComponentProps<'div'> & Readonly<{ as?: Surface }>

/** A card. Rendered as a `section` or `article` it becomes a landmark only when it is given a name. */
export function Card({ as: Tag = 'div', className, ...props }: CardProps) {
  return <Tag data-slot="card" className={cn(cardClass, className)} {...props} />
}

type HeaderProps = Readonly<{ title: ReactNode; titleId?: string; description?: ReactNode; actions?: ReactNode; level?: 2 | 3; className?: string }>

/** A card's title row: what the card holds, a line about it, and its own actions on the right. */
export function CardHeader({ title, titleId, description, actions, level = 2, className }: HeaderProps) {
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b px-4 pt-3.5 pb-3', className)}>
      <div className="min-w-0">
        <Heading id={titleId} className="text-[0.9375rem] font-semibold">
          {title}
        </Heading>
        {description === undefined ? null : <div className="mt-0.5 max-w-prose text-[0.8125rem] text-muted-foreground">{description}</div>}
      </div>
      {actions === undefined ? null : <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('px-4 py-4', className)} {...props} />
}
