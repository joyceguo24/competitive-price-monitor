import { describe, expect, it } from 'vitest'
import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { isLightBulbPage } from './fleetfarm-page'

const HOST = 'www.fleetfarm.com'
const page = (slug: string) => {
  const found = catalogPageOf(`https://${HOST}/detail/${slug}/0000000000001`, HOST)
  if (found === null) throw new Error(slug)
  return found
}

/** Names of product pages from Fleet Farm's sitemap of 4 December 2026. */
const BULBS = [
  'ge-60w-led-soft-white-light-bulb-4-pk-',
  'ge-10-5w-led-relax-hd-soft-white-light-bulbs-4-ct',
  'ge-65w-equivalent-br30-relax-led-hd-soft-white-dimmable-indoor-bulb-2-pk',
  'ge-90w-equivalent-par38-led-bright-white-dimmable-outdoor-floodlight',
  'ge-65w-br30-incandescent-soft-white-indoor-floodlight-6-pk',
  'ge-motion-sensing-par38-warm-white-outdoor-floodlight',
  'ge-basic-led-60w-daylight-a19-lightbulbs-4-pack',
  'ge-4w-relax-led-cac-soft-white-clear-bent-tip-decorative-bulbs-2-pk',
  'ge-led-5w-cac-bent-tip-sw-2ct',
  'ge-inc-25w-b10-blunt-tip-clear-2ct',
  'ge-15w-chandelier-crystal-clear-2-pk-',
  'ge-25w-g16-5-soft-white-globe-light',
  'ge-40w-r14-incandescent-soft-white-indoor-spotlight',
  'ge-3w-led-red-light',
  'ge-25-watt-party-light-green',
  'ge-30-70-100w-a21-relax-led-2700k-3-way-light-bulb-1-pk',
  'ge-20-135-155w-a21-incandescent-security-2200k-3-way-light-bulb-1-pk',
  'ge-a19-c-by-ge-full-color-smart-bulb-2-pk',
  'ge-60w-a21-soft-white-led-battery-backup-smart-light-bulb',
  'ge-5-5w-led-gu10-bright-white-indoor-floodlight-light-bulb-1-pk',
  'ge-4-5w-led-daylight-refrigerator-freezer-light-bulb',
  'satco-9-5w-br30-led-3000k-floodlight-1-ct',
  'satco-15-5w-a19-led-2700k-warm-white-light-bulbs-4-pk',
  'gt-lite-dimmable-br30-light-bulb-650-lumen-2700k-6-pk',
  'sylvania-a19-soft-white-led-light-bulbs-2-pk',
  'westinghouse-13-watt-mini-twist-cfl-bulbs-4-pk-',
  'westinghouse-35-watt-eco-halogen-flood-light',
  'moonrays-20w-12v-clear-mr-16-halogen-light-bulb',
]

const NOT_BULBS = [
  'sylvania-silverstar-halogen-headlight-bulb-9006stbp',
  'sylvania-long-life-mini-bulb-1156llbp2',
  'basic-incandescent-miniature-bulbs-1157-10-pk',
  'sylvania-9006-white-led-bulb-2-pk',
  'sylvania-h11-white-led-bulb-2-pk',
  'sylvania-led-auxiliary-replacement-bulb-1156slbp2',
  'peterson-amber-2-bulb-side-marker-light',
  'hillman-screw-base-bulb-for-6v-lantern-4-9v-x-0-30-amp',
  'ge-0-5w-led-c7-night-light-replacement-clear-bulbs-2-pk',
  'sylvania-clear-c7-replacement-bulbs',
  'workmax-24-ft-12-pc-led-bulb-outdoor-string-lights',
  'ge-c-by-ge-c-start-wi-fi-smart-switch-dimmer-for-all-bulbs',
  'westinghouse-wi-fi-smart-plug-indoor-wi-fi-control',
  'ge-c-by-ge-80-in-plug-in-smart-strip-under-cabinet-led-lights',
  'leviton-pull-chain-led-lampholder-w-10w-led-lamp-guard',
  'ge-120w-equivalent-par38-led-warm-white-dimmable-outdoor-nighthawk-light-fixture',
  'ge-10-5w-led-outdoor-soft-white-post-light',
  'halo-bronze-led-twin-head-floodlight',
  'all-pro-100-watt-vapor-tight-incandescent-floodlight',
  'exhart-edison-bulb-solar-lantern',
  'ge-2-pk-32w-t8-utility-cool-white-fluorescent-light-bulb',
  'ge-universal-t8-t12-48-in-led-daylight-slim-tube-1-ct',
  'ge-13w-t4-soft-white-plug-in-biax-light-bulb',
  'ge-edison-25w-g9-halogen-low-voltage-lighting-bulb',
  'ge-10w-a19-led-2700k-frosted-bi-pin-light-bulb-1-pk',
  'ge-125w-r40-clear-incandescent-heat-lamp-light-bulb',
  'little-giant-250w-red-replacement-bulb-for-brooder-lamp',
  'ge-9w-led-a19-grow-light-1-ct',
  'ge-120w-plant-light-br40-standard-flood-light-bulb',
  'ge-175w-multi-vapor-hid-metal-halide-light-bulb',
  'gt-lite-10-000-lumen-adjustable-3-panel-led-garage-bulb',
  'attwood-primer-bulb',
  'fiskars-9-in-bulb-planter',
  'espoma-4-lb-organic-bulb-tone-bulb-flower-food',
  'plumbcraft-5-in-rubber-plunger-w-a-19-in-wood-handle',
  'johns-manville-15-in-x-25-ft-r30-unfaced-fiberglass-insulation-roll-31-25-sqft-',
  'thoughtfully-lightbulb-cocktail-mixers-set',
  'duracell-coppertop-aa-batteries-20-pk',
  'marklyn-goup-inc-multigloz-194-led-performance-drop-in-replacement-bulbs-w-wireless-remote-control',
  'seasense-26-in-to-48-in-led-stern-light-black-light-only-',
  'sylvania-2-5v-clear-mini-replacement-bulbs-5-pk',
  'sylvania-g40-soft-glow-replacement-bulbs-2-pk-assorted',
  'ge-edison-50w-gy-6-35-halogen-light',
  'satco-60w-multi-beam-basic-led-utility-light',
]

describe('Fleet Farm light bulb pages', () => {
  it.each(BULBS)('takes %s', (slug) => {
    expect(isLightBulbPage(page(slug))).toBe(true)
  })

  it.each(NOT_BULBS)('passes by %s', (slug) => {
    expect(isLightBulbPage(page(slug))).toBe(false)
  })
})
