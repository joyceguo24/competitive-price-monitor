'use client'

import { X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { type ReactNode, useRef } from 'react'
import { useEscapeToClose, useInertOutside, useIsWide, usePanelFocus } from './side-panel-hooks'

type SidePanelProps = Readonly<{
  /** The panel's id: links that open it end with `#` and this id. */
  id: string
  /** The id of the panel's heading, which names the panel. */
  labelledBy: string
  /** The address of the same list with nothing open. */
  closeHref: string
  /** Changes when another item is opened in the same panel, which moves the focus to it again. */
  openKey: string | number
  header: ReactNode
  children: ReactNode
}>

/**
 * One item of a list in full. On a wide screen it sits beside the list, which
 * stays usable, so the next row opens in the same panel. On a narrower one it
 * slides over the list as a modal sheet with a backdrop. The open item is in
 * the address, so the panel can be bookmarked and shared, and Close is a link.
 *
 * The page puts the panel after the list, in a grid that gives it its column
 * on a wide screen: see `withSidePanel`.
 */
export function SidePanel({ id, labelledBy, closeHref, openKey, header, children }: SidePanelProps) {
  const router = useRouter()
  const wrapperRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const isWide = useIsWide()
  usePanelFocus(openKey, panelRef, bodyRef)
  useEscapeToClose(closeHref, panelRef)
  useInertOutside(wrapperRef, !isWide)
  return (
    <div ref={wrapperRef} className="contents">
      {/* A click beside the sheet closes it, as it does on any sheet. Decorative: Escape and Close do the same from the keyboard. */}
      <div aria-hidden="true" onClick={() => router.push(closeHref, { scroll: false })} className="fixed inset-0 z-40 bg-black/40 xl:hidden motion-safe:animate-in motion-safe:fade-in-0" />
      <section
        id={id}
        ref={panelRef}
        tabIndex={-1}
        aria-labelledby={labelledBy}
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l bg-card text-card-foreground shadow-[-8px_0_24px_-12px_rgb(0_0_0/0.25)] outline-none sm:w-[min(38rem,94vw)] motion-safe:animate-in motion-safe:slide-in-from-right-8 motion-safe:fade-in-0 motion-safe:duration-200 xl:sticky xl:inset-auto xl:top-16 xl:z-auto xl:max-h-[calc(100dvh-5rem)] xl:w-auto xl:border xl:border-t-[3px] xl:border-t-navy xl:shadow-none"
      >
        <div className="flex items-start gap-3 border-b px-4 py-3">
          <div className="min-w-0 flex-1">{header}</div>
          <Link
            href={closeHref}
            scroll={false}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-input px-2 py-1 text-[0.8125rem] font-medium text-foreground transition-colors hover:bg-muted"
          >
            <X aria-hidden="true" className="size-3.5" />
            Close
          </Link>
        </div>
        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
          {children}
        </div>
      </section>
    </div>
  )
}
