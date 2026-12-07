import { CHEMISTRIES, type Chemistry, SCOPE_REASONS, type ScopeReason, SIZES, type Size } from '@/core/normalize/types'
import { categoryProfile } from '@/core/profiles/registry'
import { type ProfileId, type ProfileLabels, type SlotName, UNKNOWN } from '@/core/profiles/types'
import { CHEMISTRY_LABELS, RECHARGEABLE_LABELS, SCOPE_REASON_LABELS, sizeText } from '../products/labels'

/**
 * The words for a product's attributes, by its profile. Batteries keep the
 * labels they always had (`../products/labels`); the other profiles bring
 * their own (`src/core/profiles/<profile>`).
 */

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T => (values as readonly string[]).includes(value)

function batteryValue(slot: SlotName, value: string): string {
  if (slot === 'size') return isOneOf<Size>(SIZES, value) ? sizeText(value) : value
  if (slot === 'chemistry') return isOneOf<Chemistry>(CHEMISTRIES, value) ? CHEMISTRY_LABELS[value] : value
  return value === 'yes' || value === 'no' || value === UNKNOWN ? RECHARGEABLE_LABELS[value] : value
}

const BATTERY_LABELS: ProfileLabels = Object.freeze({
  name: 'Batteries',
  unit: 'cell',
  units: 'cells',
  slots: Object.freeze({ size: 'Size', chemistry: 'Chemistry', rechargeable: 'Rechargeable' }),
  value: batteryValue,
  scopeReason: (reason: string): string => (isOneOf<ScopeReason>(SCOPE_REASONS, reason) ? SCOPE_REASON_LABELS[reason] : reason),
  detail: (key: string): string => key,
})

export const labelsFor = (profile: ProfileId): ProfileLabels => (profile === 'batteries' ? BATTERY_LABELS : categoryProfile(profile).labels)

/** "Cells per pack", "Bags per pack". */
export const perPackText = (labels: ProfileLabels): string => `${labels.units.charAt(0).toUpperCase()}${labels.units.slice(1)} per pack`
