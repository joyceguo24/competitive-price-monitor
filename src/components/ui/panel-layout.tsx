import type { ReactNode } from 'react'

/** How a page makes room for a side panel. Not a client module: pages call these while they render on the server. */

/** The grid that gives an open panel its own column beside the list on a wide screen. Nothing changes while no panel is open. */
export const withSidePanel = (isOpen: boolean): string => (isOpen ? 'xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(24rem,30rem)] xl:items-start xl:gap-6' : '')

/** A part of a panel under its own heading, set off from the part before it by a line. */
export function PanelSection({ title, children }: Readonly<{ title: ReactNode; children: ReactNode }>) {
  return (
    <section className="flex flex-col gap-2.5 border-t pt-4">
      <h3 className="text-[0.6875rem] font-semibold tracking-[0.07em] text-muted-foreground uppercase">{title}</h3>
      {children}
    </section>
  )
}
