'use client'

import { Dialog } from '@base-ui/react/dialog'
import { Menu, X } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Brand, NavLinks } from './nav-links'

const BAR = 'sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-sidebar/90 px-4 backdrop-blur-md lg:hidden'

/** The top bar while the address is not known yet, on a page whose address has a variable part: the menu comes a moment later. */
export function MobileNavFallback() {
  return (
    <div className={BAR}>
      <Brand />
      <span aria-hidden="true" className="size-10" />
    </div>
  )
}

/**
 * The top bar and menu on a narrow screen, where the sidebar does not fit.
 * The menu is a dialog: it takes the focus, Escape closes it, and following a
 * link closes it too.
 */
export function MobileNav() {
  const pathname = usePathname()
  // The menu is open on the page it was opened on. A page change from anywhere, the back button too, closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null)
  const isOpen = openedOn !== null && openedOn === pathname
  const setIsOpen = (open: boolean): void => setOpenedOn(open ? pathname : null)

  return (
    <div className={BAR}>
      <Brand />
      <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
        <Dialog.Trigger
          aria-label="Open the menu"
          className="inline-flex size-10 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Menu aria-hidden="true" className="size-5" />
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/30 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/60" />
          <Dialog.Popup className="fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-6 overflow-y-auto overscroll-contain border-r bg-sidebar p-4 shadow-xl outline-none transition-transform duration-200 ease-out data-ending-style:-translate-x-full data-starting-style:-translate-x-full">
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="sr-only">Menu</Dialog.Title>
              <Brand onNavigate={() => setIsOpen(false)} />
              <Dialog.Close
                aria-label="Close the menu"
                className="inline-flex size-10 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X aria-hidden="true" className="size-5" />
              </Dialog.Close>
            </div>
            <nav aria-label="Main">
              <NavLinks onNavigate={() => setIsOpen(false)} />
            </nav>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  )
}
