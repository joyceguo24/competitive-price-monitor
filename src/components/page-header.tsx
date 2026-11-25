import type { ReactNode } from 'react'

export function PageHeader({ title, description }: Readonly<{ title: string; description: ReactNode }>) {
  return (
    <header className="mb-8">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p>
    </header>
  )
}
