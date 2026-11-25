import { cents, formatCents } from '@/core/money/money'
import type { Availability, PriceStatus } from '@/core/prices/price-fact'
import type { AttributeSource, Chemistry, PerformanceTier, Rechargeable, ScopeReason, Size } from '@/core/normalize/types'
import type { LatestPrice, ScopeView } from '@/db/queries/product-list'

export const PRICE_STATUS_LABELS: Readonly<Record<PriceStatus, string>> = {
  ok: 'Price shown',
  hidden: 'Price hidden',
  range: 'Price range',
  unavailable: 'Unavailable',
  parse_failed: 'Could not read price',
}

export const AVAILABILITY_LABELS: Readonly<Record<Availability, string>> = {
  in_stock: 'In stock',
  out_of_stock: 'Out of stock',
  limited: 'Limited stock',
  unknown: 'Stock not shown',
}

/** A stored amount in cents as dollars and cents. */
export const moneyText = (amountCents: number): string => formatCents(cents(amountCents))

type Priced = Pick<LatestPrice, 'priceStatus' | 'priceCents'>

/** A price as text, or why there is none. Never a guess. */
export function priceText(price: Priced | null): string {
  if (price === null) return 'No price recorded'
  return price.priceStatus === 'ok' && price.priceCents !== null ? moneyText(price.priceCents) : PRICE_STATUS_LABELS[price.priceStatus]
}

export const SCOPE_VIEW_LABELS: Readonly<Record<ScopeView, string>> = {
  in: 'Compared products',
  out: 'Not compared',
  incomplete: 'Missing an attribute',
  all: 'All products',
}

/** Why a product is not compared. */
export const SCOPE_REASON_LABELS: Readonly<Record<ScopeReason, string>> = {
  charger: 'Charger',
  bundle: 'Sold with a charger or device',
  accessory: 'Accessory',
  device: 'Device',
  power_tool_pack: 'Power-tool battery',
  vehicle_battery: 'Vehicle or lead-acid battery',
  device_pack: 'Battery pack for a device',
  multi_size: 'Several sizes in one pack',
  size_outside_vocabulary: 'Size not compared',
}

export const ATTRIBUTE_SOURCE_LABELS: Readonly<Record<AttributeSource, string>> = {
  spec_table: 'Specification table',
  structured_data: 'Retailer field',
  title: 'Title',
  size_code: 'Size name',
  model_decode: 'Model number',
  product_line: 'Product line',
  chemistry: 'Chemistry',
  assumed_single: 'Assumed: no count given',
  none: '',
}

export const CHEMISTRY_LABELS: Readonly<Record<Chemistry, string>> = {
  alkaline: 'Alkaline',
  lithium_primary: 'Lithium (not rechargeable)',
  nimh: 'NiMH',
  li_ion: 'Lithium-ion',
  zinc_carbon: 'Zinc-carbon',
  silver_oxide: 'Silver oxide',
  zinc_air: 'Zinc-air',
  unknown: 'Unknown',
}

export const RECHARGEABLE_LABELS: Readonly<Record<Rechargeable, string>> = { yes: 'Yes', no: 'No', unknown: 'Unknown' }

export const TIER_LABELS: Readonly<Record<PerformanceTier, string>> = { economy: 'Economy', standard: 'Standard', premium: 'Premium', unknown: 'Unknown' }

export function sizeText(size: Size): string {
  if (size === 'multiple') return 'Several sizes'
  if (size === 'other') return 'Other size'
  return size === 'unknown' ? 'Unknown' : size
}

export const packCountText = (count: number | null): string => (count === null ? 'Unknown' : String(count))
