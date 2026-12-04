import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { describe, expect, it } from 'vitest'
import { isPowerToolPage } from './fleetfarm-pages'

const HOST = 'www.fleetfarm.com'
const page = (slug: string) => {
  const found = catalogPageOf(`https://${HOST}/detail/${slug}/0000000000001`, HOST)
  if (found === null) throw new Error(slug)
  return found
}

/** Names of product pages from Fleet Farm's sitemap of 4 December 2026. */
const POWER_TOOL_PAGES = [
  'milwaukee-m18-fuel-1-2-in-hammer-drill-driver-kit',
  'dewalt-20v-max-xr-1-2-in-brushless-cordless-drill-driver-kit-w-battery',
  'dewalt-atomic-20v-max-1-4-in-brushless-cordless-3-speed-impact-driver-tool-only',
  'milwaukee-m12-fuel-3-8-in-cordless-ratchet-tool-only',
  'milwaukee-m18-fuel-30-degree-framing-nailer-tool-only',
  'dewalt-flexvolt-60v-max-brushless-7-25-in-cordless-circular-saw-w-brake-kit',
  'dewalt-20v-max-5-0-ah-lithium-ion-battery-pack-2-pk',
  'milwaukee-m18-redlithium-xc-5-0-ah-extended-capacity-battery-pack-2-pk',
  'dewalt-20v-max-xr-4ah-dual-pack-battey',
  'milwaukee-2-pack-m12-redlithium-cp2-0-batteries',
  'milwaukee-m18-six-pack-sequential-charger',
  'dewalt-12v-max-20v-max-flexvolt-6-amp-fast-charger',
  'dewalt-toughsystem-2-0-20v-dual-port-charger-box',
  'milwaukee-m12-2-0-ah-battery-charger-starter-kit',
  'dewalt-20v-max-10-tool-combo-kit',
  'milwaukee-m18-fuel-1-2-in-htiw-w-friction-ring-grease-gun-combo-kit',
  'milwaukee-m18-rover-cordless-led-flood-light',
  'milwaukee-m18-fuel-packout-cordless-2-5-gallon-wet-dry-vacuum',
  'milwaukee-15-0-amp-super-sawzall-corded-reciprocating-saw',
  'dewalt-7-1-4-in-lightweight-circular-saw',
  'milwaukee-m12-propex-cordless-expansion-tool',
  // Wide on purpose: a powered product of no known kind, and a tool its model number may show to be corded.
  'milwaukee-m18-fuel-striker-hammer-chisel-bare-tool',
  'dewalt-1-2-in-impact-wrench-w-detent-pin-anvil',
]

const OTHER_PAGES = [
  'dewalt-max-fit-screw-driving-bits-set-w-toughcase-system-50-pc',
  'dewalt-7-1-4-in-24t-circular-saw-blade',
  'dewalt-18v-to-20v-battery-adapter',
  'milwaukee-m18-high-torque-impact-wrench-protective-boot',
  'milwaukee-m12-men-s-heated-toughshell-work-jacket-w-battery',
  'milwaukee-packout-m18-battery-rack',
  'milwaukee-m18-bluetooth-jobsite-radio',
  'milwaukee-m18-fuel-16-in-chainsaw-kit-',
  'dewalt-20v-max-xr-brushless-cordless-pole-saw-bare-tool',
  'dewalt-3-8-in-drive-pneumatic-ratchet',
  'milwaukee-m18-70-000-btu-forced-air-propane-heater',
  'milwaukee-1-2-in-drive-18-in-flex-head-ratchet',
  'milwaukee-325-lumen-led-focusing-flashlight',
  'dewalt-16-oz-rip-claw-steel-hammer',
  'dewalt-25-ft-atomic-compact-series-tape-measure',
  'milwaukee-brewers-multi-use-fan-decals-6-pk',
  'dewalt-men-s-dune-brown-kitted-heavy-duty-heated-jacket',
  'black-decker-20v-max-lithium-ion-battery',
  'dorman-m12-gasket-assortment',
  'duracell-coppertop-aa-batteries-20-pk',
]

describe('Fleet Farm power tool pages', () => {
  it.each(POWER_TOOL_PAGES)('takes %s', (slug) => {
    expect(isPowerToolPage(page(slug))).toBe(true)
  })

  it.each(OTHER_PAGES)('passes by %s', (slug) => {
    expect(isPowerToolPage(page(slug))).toBe(false)
  })
})
