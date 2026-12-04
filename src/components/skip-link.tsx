'use client'

import type { MouseEvent } from 'react'

const MAIN_ID = 'main'

/**
 * The first stop for the keyboard: it moves the focus past the menu to the
 * page. With scripts it moves the focus itself and leaves the address alone:
 * a plain "#main" adds a history entry the router does not know, and Back
 * would then need pressing twice. Without scripts the link still works.
 */
export function SkipLink() {
  const skip = (event: MouseEvent<HTMLAnchorElement>): void => {
    const main = document.getElementById(MAIN_ID)
    if (main === null) return
    event.preventDefault()
    main.focus({ preventScroll: true })
    main.scrollIntoView({ block: 'start' })
  }
  return (
    <a
      href={`#${MAIN_ID}`}
      onClick={skip}
      className="sr-only z-50 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-lg focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
    >
      Skip to main content
    </a>
  )
}
