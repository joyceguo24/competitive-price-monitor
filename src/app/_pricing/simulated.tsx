import type { ReactNode } from 'react'

/** Marks a value that rests on made-up data. */
export function SimulatedBadge() {
  return <span className="ml-2 rounded border px-1 text-xs font-normal">Simulated</span>
}

/** A notice that what follows rests on made-up data. */
export function SimulatedNote({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p role="note" className="rounded-md border border-dashed p-3 text-sm">
      {children}
    </p>
  )
}

/** "all 77", "12 of the 77": how many of our products in a comparison carry made-up prices. */
export function simulatedShareText(simulated: number, total: number): string {
  return simulated >= total ? `all ${total}` : `${simulated} of the ${total}`
}
