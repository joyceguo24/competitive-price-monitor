'use client'

import { useEffect, useRef } from 'react'

/**
 * Keeps the fields of the form it sits in showing the given values. A GET
 * form's fields are uncontrolled, and after Clear or the Back button the page
 * stays mounted while the address changes, so they would go on showing the
 * old filters. Setting them here keeps the focus where it is, which a fresh
 * form would not. A field the person is typing in is only changed when the
 * values themselves change, never on a re-render that keeps them.
 */
export function FieldSync({ values }: Readonly<{ values: Readonly<Record<string, string>> }>) {
  const markerRef = useRef<HTMLSpanElement>(null)
  // One string, so the effect runs when a value changes, not when an equal object is passed again.
  const signature = JSON.stringify(values)
  // The values the fields were last given. The server rendered them already, so the first run changes nothing:
  // a choice made before the page had finished loading must not be undone.
  const appliedRef = useRef(signature)
  useEffect(() => {
    if (appliedRef.current === signature) return
    appliedRef.current = signature
    const form = markerRef.current?.closest('form')
    if (form === null || form === undefined) return
    const wanted = JSON.parse(signature) as Readonly<Record<string, string>>
    Object.entries(wanted).forEach(([name, value]) => {
      const field = form.elements.namedItem(name)
      if ((field instanceof HTMLInputElement || field instanceof HTMLSelectElement) && field.value !== value) field.value = value
    })
  }, [signature])
  return <span ref={markerRef} hidden />
}
