import { describe, expect, it } from 'vitest'
import { catalogPageOf, isBatteryPage } from './fleetfarm-catalog'

const HOST = 'www.fleetfarm.com'
const page = (slug: string) => {
  const found = catalogPageOf(`https://${HOST}/detail/${slug}/0000000000001`, HOST)
  if (found === null) throw new Error(slug)
  return found
}

/** Names of product pages from Fleet Farm's sitemap of 4 December 2026. */
const BATTERIES = [
  'duracell-coppertop-aa-batteries-20-pk',
  'duracell-coppertop-9v-batteries-2-pk',
  'duracell-coppertop-aaa-batteries-16-pk-',
  'duracell-optimum-aa-alkaline-batteries-12-pk',
  'duracell-2032-lithium-coin-battery-2-pk',
  'duracell-cr2-lithium-battery-2-pk',
  'duracell-dl123a-lithium-3v-battery',
  'duracell-mn-21-23-12v-alkaline-battery-2-pk',
  'duracell-rechargeable-aa-batteries-4-pk',
  'energizer-max-aa-alkaline-batteries-16-pk',
  'energizer-max-c-cell-alkaline-batteries',
  'energizer-ultimate-lithium-aaa-batteries',
  'energizer-2032-3v-lithium-coin-batteries-2-pk',
  'energizer-6-pk-2032-batteries-3v-lithium-coin-batteries',
  'energizer-357-303-button-cell-batteries-3-pk',
  'energizer-377-silver-oxide-button-cell-battery-1-pk',
  'energizer-a23-miniature-alkaline-batteries-2-pk',
  'energizer-aaaa-miniature-batteries-2-pk',
  'energizer-n-1-5v-alkaline-small-batteries-2-pk',
  'energizer-123-lithium-3v-photo-batteries-2-pk',
  'energizer-hearing-aid-batteries-size-13-orange-tab-8-pk',
  'energizer-super-heavy-duty-1209-6-volt-spring-lantern-battery',
  'eveready-gold-9v-alkaline-battery-1-pk-',
  'eveready-gold-d-alkaline-batteries-4-pk-',
  'powermax-aa-alkaline-batteries-48-pk',
  'powermax-9v-acdelco-alkaline-batteries-1-pk',
  'acdelco-aaa-alkaline-batteries-12-pk',
  'rayovac-high-energy-aaa-alkaline-batteries-30-pk',
  'rayovac-aa-nimh-rechargeable-plus-batteries-4-pk',
  'rayovac-6v-spring-terminal-battery',
  'hy-ko-products-fob-battery-cr2032',
  'streamlight-cr123a-lithium-batteries-2-pk',
  'moonrays-rechargeable-ni-mh-aaa-batteries-4-pk-',
]

const NOT_BATTERIES = [
  'duracell-ion-speed-4000-battery-charger',
  'energizer-aa-aaa-overnight-rechargeable-battery-charger',
  'energizer-15-ft-battery-operated-led-multi-colored-rope-lights',
  'energizer-8-function-b-o-led-hanging-reindeer-decor-3-pk',
  'energizer-max-universal-power-bank-30-000-mah-15w-usb-c-3-port',
  'energizer-vision-hd-led-headlight',
  'gallagher-m160-fence-energizer',
  'zareba-6v-solar-replacement-battery',
  'parmak-6v-gel-replacement-battery-for-parmak-solar-powered-fencers',
  'ace-agm-agm-ace-battery-grp-34-84-mo-750-cca',
  'all-temp-voltlithx-class-24-100ah-lithium-battery',
  'dewalt-20v-max-5-0-ah-lithium-ion-battery-pack',
  'upg-12v-12ah-lithium-lfp-battery',
  'actionheat-adult-black-aa-battery-heated-fleece-gloves',
  'actionheat-5v-9300-extended-life-battery-kit',
  'battery-tender-2000-amp-power-station-with-100-watt-inverter',
  'bestway-d-cell-battery-air-pump',
  'first-alert-10-year-lithium-battery-sealed-ionization-smoke-alarm',
  'rayovac-3-aaa-cree-led-virtually-indestructible-headlight',
  'lucky-duck-6v-rechargeable-battery',
  '44-north-women-s-legend-long-sleeve-button-front-flannel',
  'powermax-2-spool-directional-control-valve',
]

describe('Fleet Farm battery pages', () => {
  it.each(BATTERIES)('takes %s', (slug) => {
    expect(isBatteryPage(page(slug))).toBe(true)
  })

  it.each(NOT_BATTERIES)('passes by %s', (slug) => {
    expect(isBatteryPage(page(slug))).toBe(false)
  })

  it('reads a product page address into its path, name and item number', () => {
    expect(catalogPageOf(`https://${HOST}/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567`, HOST)).toEqual({
      path: '/detail/duracell-coppertop-aa-batteries-20-pk/0000000068567',
      slug: 'duracell-coppertop-aa-batteries-20-pk',
      itemNumber: '0000000068567',
    })
  })

  it.each([
    'not an address',
    `http://${HOST}/detail/a/1`,
    'https://example.com/detail/a/1',
    `https://${HOST}/category/home-household/electronics/batteries`,
    `https://${HOST}/detail/a/1?sort=price`,
    `https://${HOST}/detail/a/1#top`,
    `https://${HOST}/detail/A-B/1`,
    `https://${HOST}/detail/a/b/1`,
    `https://${HOST}/detail/a/not-a-number`,
  ])('is not a product page: %s', (location) => {
    expect(catalogPageOf(location, HOST)).toBeNull()
  })
})
