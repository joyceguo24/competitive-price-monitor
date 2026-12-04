'use client'

import { Dialog } from '@base-ui/react/dialog'
import { Menu, X } from 'lucide-react'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Brand, NavLinks } from './nav-links'

const BUTTON = 'inline-flex size-10 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2'

/** The menu button's place while the address is not known yet, on a page whose address has a variable part: the button comes a moment later. */
export function MobileNavFallback() {
  return <span aria-hidden="true" className="size-10" />
}

/**
 * The menu on a narrow screen, where the links do not fit in the top bar. It
 * is a dialog: it takes the focus, Escape closes it, and following a link
 * closes it too.
 */
export function MobileNav() {
  const pathname = usePathname()
  // The menu is open on the page it was opened on. A page change from anywhere, the back button too, closes it.
  const [openedOn, setOpenedOn] = useState<string | null>(null)
  const isOpen = openedOn !== null && openedOn === pathname
  const setIsOpen = (open: boolean): void => setOpenedOn(open ? pathname : null)

  return (
    <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
      <Dialog.Trigger aria-label="Open the menu" className={`${BUTTON} -mr-2 text-navy-foreground hover:bg-white/10 focus-visible:outline-white`}>
        <Menu aria-hidden="true" className="size-5" />
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-black/40 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col gap-5 overflow-y-auto overscroll-contain border-l bg-card p-4 outline-none transition-transform duration-200 ease-out data-ending-style:translate-x-full data-starting-style:translate-x-full">
          <div className="flex items-center justify-between gap-2 border-b pb-3">
            <Dialog.Title className="sr-only">Menu</Dialog.Title>
            <Brand tone="plain" onNavigate={() => setIsOpen(false)} />
            <Dialog.Close aria-label="Close the menu" className={`${BUTTON} -mr-2 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-ring`}>
              <X aria-hidden="true" className="size-5" />
            </Dialog.Close>
          </div>
          <nav aria-label="Main">
            <NavLinks layout="menu" onNavigate={() => setIsOpen(false)} />
          </nav>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
