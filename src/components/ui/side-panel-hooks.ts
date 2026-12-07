import { useRouter } from 'next/navigation'
import { type RefObject, useEffect, useRef, useSyncExternalStore } from 'react'

/**
 * How the side panel behaves. From the `xl` width up it sits beside the list
 * and leaves it usable; below that it covers the list, so it acts as a modal
 * sheet: everything else is inert until it closes.
 */

/** Tailwind's `xl`: keep the two in step. */
const WIDE_QUERY = '(min-width: 80rem)'

const subscribeToWidth = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(WIDE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** True when the panel has room beside the list. The server cannot know, and says it has: nothing is made inert before the page runs. */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribeToWidth, () => window.matchMedia(WIDE_QUERY).matches, () => true)
}

/** The element and its ancestors up to, not including, the body. */
const ancestorsOf = (element: Element): readonly Element[] =>
  element === document.body || element.parentElement === null ? [] : [element, ...ancestorsOf(element.parentElement)]

/** Makes everything on the page but `keep` inert, and returns how to undo exactly that, leaving alone what was inert already. */
function inertOutside(keep: Element): () => void {
  const others = ancestorsOf(keep).flatMap((node) =>
    Array.from(node.parentElement?.children ?? []).filter((sibling) => sibling !== node && !sibling.hasAttribute('inert') && sibling.tagName !== 'SCRIPT'),
  )
  others.forEach((element) => element.setAttribute('inert', ''))
  return () => others.forEach((element) => element.removeAttribute('inert'))
}

/** While `isModal`, nothing outside `keepRef` takes the focus or a click, and a screen reader stays in the panel. */
export function useInertOutside(keepRef: RefObject<HTMLElement | null>, isModal: boolean): void {
  useEffect(() => {
    const keep = keepRef.current
    if (!isModal || keep === null) return undefined
    return inertOutside(keep)
  }, [keepRef, isModal])
}

/**
 * Each item opens at its top with the focus in the panel, and the link that
 * opened it is remembered. A page shown again with the Back button keeps its
 * place: only a new item moves anything. When the panel goes and the focus
 * went with it, the opener gets it back; focus that moved on stays there.
 */
export function usePanelFocus(openKey: string | number, panelRef: RefObject<HTMLElement | null>, bodyRef: RefObject<HTMLElement | null>): void {
  const openerRef = useRef<HTMLElement | null>(null)
  const shownKeyRef = useRef<string | number | null>(null)
  useEffect(() => {
    if (shownKeyRef.current === openKey) return
    shownKeyRef.current = openKey
    const active = document.activeElement
    if (active instanceof HTMLElement && !panelRef.current?.contains(active)) openerRef.current = active
    bodyRef.current?.scrollTo({ top: 0 })
    panelRef.current?.focus({ preventScroll: true })
  }, [openKey, panelRef, bodyRef])
  useEffect(
    () => () => {
      const opener = openerRef.current
      const isLost = document.activeElement === null || document.activeElement === document.body
      if (isLost && opener?.isConnected) opener.focus({ preventScroll: true })
    },
    [],
  )
}

/** A dialog on screen (the menu, a confirmation) has the first claim on Escape. A hidden page's dialog does not count. */
const isDialogShown = (): boolean => Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"]')).some((dialog) => dialog.checkVisibility())

/** Escape in a text box or list elsewhere on the page belongs to that field (it clears a search), not to the panel. */
const isFieldOutside = (target: EventTarget | null, panel: HTMLElement | null): boolean =>
  target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable="true"]') && !(panel?.contains(target) ?? false)

/** Escape goes to the list with nothing open, unless the key belongs to something else. */
export function useEscapeToClose(closeHref: string, panelRef: RefObject<HTMLElement | null>): void {
  const router = useRouter()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      if (isDialogShown() || isFieldOutside(event.target, panelRef.current)) return
      router.push(closeHref, { scroll: false })
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [closeHref, panelRef, router])
}
