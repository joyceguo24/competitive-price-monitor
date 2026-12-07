import { describe, expect, it } from 'vitest'
import { catalogPageOf } from '@/core/sources/fleetfarm-catalog'
import { isTrashBagPage } from './page-filter'

const HOST = 'www.fleetfarm.com'
const page = (slug: string) => {
  const found = catalogPageOf(`https://${HOST}/detail/${slug}/0000000000001`, HOST)
  if (found === null) throw new Error(slug)
  return found
}

/** Names of product pages from Fleet Farm's sitemap of 4 December 2026. */
const TRASH_BAGS = [
  '13-gal-tall-kitchen-drawstring-trash-bags-20-ct',
  '30-gal-trash-bags-w-flap-tie-closure-10-ct',
  'glad-13-gal-tall-kitchen-drawstring-trash-bags-120-ct',
  'glad-forceflex-plus-tall-kitchen-garbage-bags-80-ct',
  'glad-13-gal-kitchen-quick-tie-bags-80-ct-',
  'glad-lavender-odorshield-tall-kitchen-bags-40-ct',
  'glad-tall-kitchen-drawstring-bags-antimicrobial',
  'glad-68-ct-13-gallon-tall-kitchen',
  'glad-100-ct-13-gallon-force-flex-fragrance-free-draw-string',
  'glad-50-ct-30-gallon-force-flex-mountain-air-clorox-odor-shield-draw-sring',
  'hefty-13-gal-strong-trash-can-liner-120-ct',
  'hefty-45-gal-refuse-liners-25-ct',
  'hefty-14-ct-42-gallon-contractor-load-carry-contractor-bags',
  'hefty-39-gal-lawn-leaf-trash-bags-38-ct',
  'essential-everyday-4-gal-wastebasket-liner-flap-tie-trash-bags-26-ct',
  'essential-everyday-45-gal-heavy-duty-contractor-twist-tie-waste-bags-20-ct',
  'iron-hold-55-gal-black-heavy-duty-wing-tie-drum-liners-18-ct',
  'iron-brigade-30-gal-recycling-bags-blue-tint',
  'iron-brigade-medium-garbage-bags-20-ct-',
  'fleet-farm-5-pk-lawn-leaf-bags',
  'color-scents-4-gal-lavender-small-trash-bags-for-bathroom-60-ct',
  'rough-stuff-42-gal-heavy-duty-contractor-plastic-garbage-trash-bags-20-ct-',
  // A novelty lawn bag: collected, then set aside by the normalizer's scope rules.
  'fun-world-32-gal-pumpkin-lawn-bag',
]

const NOT_TRASH_BAGS = [
  'sterilite-13-gal-white-touch-top-wastebasket',
  'rubbermaid-roughneck-32-gal-trash-can',
  'brute-trash-can-dolly',
  'high-road-hanging-trash-bag-black',
  'eskimo-e-hub-waste-bag-holder',
  'glad-clean-go-waste-bag-dispenser-sanitizing-spray-15-ct',
  'glad-scented-pet-waste-bags-90-ct',
  'spotty-earth-conscious-dog-waste-bags-120-ct',
  'fresh-kitty-jumbo-drawstring-litter-box-liners-15-ct-',
  'reliance-double-doodie-waste-bags-w-bio-gel-6-pk',
  'hefty-1-gal-slider-stand-fill-freezer-storage-bags-25-ct',
  'presto-2-gal-reclosable-freezer-bags-10-ct-',
  'foodsaver-gallon-refill-bags-13-ct-',
  'glad-press-n-seal-wrap',
  'craftsman-12-gal-dust-collection-bags-2-pk',
  'plastilite-5-6-gal-pail-liner',
  'terraking-54-cu-ft-standard-leaf-bag',
  'dewalt-20v-max-cordless-5-tool-combo-kit-w-batteries-contractor-bag',
  'igloo-hlc-12-can-realtree-camo-cooler-bag',
  'home-basics-natural-welcome-to-our-kitchen-flour-sack-towel',
  'milo-s-kitchen-chicken-meatballs-dog-treats-18-oz-bag',
  'workmax-8-ft-x-8-ft-green-black-6-mil-drawstring-tarp',
  'insinkerator-power-1-hp-garbage-disposal',
  '13-fishing-trash-panda-walking-frog',
]

describe('Fleet Farm trash bag pages', () => {
  it.each(TRASH_BAGS)('takes %s', (slug) => {
    expect(isTrashBagPage(page(slug))).toBe(true)
  })

  it.each(NOT_TRASH_BAGS)('passes by %s', (slug) => {
    expect(isTrashBagPage(page(slug))).toBe(false)
  })
})
