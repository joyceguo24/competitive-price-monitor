import { describe, expect, it } from 'vitest'
import { findBagType, typeOfCapacity } from './bag-type'

describe('findBagType', () => {
  it.each([
    ['13 Gal. Tall Kitchen Drawstring Trash Bags (110-Count)', 'kitchen'],
    ['Glad ForceFlexPlus Tall Kitchen Garbage Bags - 40 Ct', 'kitchen'],
    ['Color Scents 4 Gal Lavender Small Trash Bags for Bathroom - 60 Ct', 'small'],
    ['Iron Brigade Medium Garbage Bags - 20 Ct', 'small'],
    ['Essential Everyday 4 Gal Wastebasket Liner Flap Tie Trash Bags - 26 Ct', 'small'],
    ['Glad 4 Gal Small Kitchen Drawstring Trash Bags', 'small'],
    ['Hefty 30 Gal Ultra Strong Large Drawstring Trash Bags - 25 Ct', 'large'],
    ['Ruffies 33 Gal Extra Large Trash Bags - 60 Ct', 'large'],
    ['Iron Hold 33 Gal Drawstring XL Trash Bags, Black - 15 Ct', 'large'],
    ['Essential Everyday 55 Gal Super Size Twist Tie Trash Bags - 20 Ct', 'large'],
    ['Iron Hold 55 Gal Black Heavy Duty Wing Tie Drum Liners - 18 Ct', 'large'],
    ['Large Outdoor Quick-Tie Trash Bags 30 Gal.', 'large'],
    ['42 Gal. Contractor Bags (32-Count)', 'contractor'],
    ["42 Gal. Contractor's Bags", 'contractor'],
    ['55 Gal. Clear Clean-Up Bags (20-Count)', 'contractor'],
    ['Iron Brigade 55 Gal Black Trash & Leaf Clean-Up Bags - 10 Ct', 'contractor'],
    ['Hefty 39 Gal Lawn & Leaf Trash Bags - 38 Ct', 'lawn_and_leaf'],
    ['Essential Everyday 39 Gal Lawn/Leaf Flap Top Trash Bags - 36 Ct', 'lawn_and_leaf'],
    ['39 Gal. Yard Waste Bags', 'lawn_and_leaf'],
    ['30 Gal. Paper Lawn and Leaf Bags (5-Count)', 'paper_lawn'],
    ['Kraft Yard Refuse Bags 30 Gal.', 'paper_lawn'],
    ['Lawn Bags, Paper, 30 Gal.', 'paper_lawn'],
    ['18 Gal. Compactor Bags (15-Count)', 'compactor'],
    ['Iron Brigade 33 Gal Recycling Bags - 30 Ct', 'recycling'],
    ['13 Gal. Recycling Tall Kitchen Drawstring Bags, Blue', 'recycling'],
  ])('reads %s', (title, expected) => {
    expect(findBagType(title)).toBe(expected)
  })

  it.each([
    'Hefty 13 Gal Strong Trash Can Liner - 120 Ct',
    'Glad ForceFlex Trash Bags - 50 Ct',
    'Trash Bags Made with Recycled Plastic',
    'Heavy Duty Trash Bags 30 Gal.',
    'Paper Plates 50 Ct',
  ])('names no type in %s', (title) => {
    expect(findBagType(title)).toBeNull()
  })
})

describe('typeOfCapacity', () => {
  it.each([
    ['2_6_gal', 'small'],
    ['4_gal', 'small'],
    ['10_gal', 'small'],
    ['13_gal', 'kitchen'],
    ['30_gal', 'large'],
    ['33_gal', 'large'],
    ['55_to_60_gal', 'large'],
    ['96_gal', 'large'],
  ])('takes %s for a %s bag', (capacity, expected) => {
    expect(typeOfCapacity(capacity)).toBe(expected)
  })

  it.each(['12_gal', '16_gal', '20_gal', 'multiple', 'unknown'])('takes %s for no type', (capacity) => {
    expect(typeOfCapacity(capacity)).toBeNull()
  })
})
