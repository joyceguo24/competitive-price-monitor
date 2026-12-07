import { describe, expect, it } from 'vitest'
import { decideScope } from './scope'

describe('decideScope', () => {
  it.each([
    '13 Gal. Tall Kitchen Drawstring Trash Bags (110-Count)',
    'Hefty 13 Gal Strong Trash Can Liner - 120 Ct',
    'Essential Everyday 4 Gal Wastebasket Liner Flap Tie Trash Bags - 26 Ct',
    'Small Wastebasket Bags 4 Gal.',
    'Tall Kitchen Drawstring Trash Bags for Kitchen Trash Can, 13 Gallon',
    'Trash Bags, Fits Most 30 Gal. Outdoor Bins',
    '42 Gal. Contractor Bags (50-Count) in Dispenser Box',
    'Trash Compactor Bags 15 in. (12-Count)',
    '3 Gal. Compostable Food Waste Bags (50-Count)',
    'Glad 68 Ct 13 Gallon Tall Kitchen',
    'Iron Hold 55 Gal Black Heavy Duty Wing Tie Drum Liners - 18 Ct',
    '42 Gal. Contractor Bags with Twist Ties (32-Count)',
    'Trash Bags, Twist Ties Included, 30 Gal.',
    'Tall Kitchen Trash Bags with Febreze Odor Eliminator (80-Count)',
  ])('compares %s', (title) => {
    expect(decideScope(title, false)).toBeNull()
  })

  it.each([
    ['Hefty 1 Gal Slider Stand & Fill Freezer Storage Bags - 25 Ct', 'food_storage'],
    ['Ziploc Gallon Storage Bags (19-Count)', 'food_storage'],
    ["Glad Press'n Seal Wrap", 'food_storage'],
    ['Glad ClingWrap 200 ft', 'food_storage'],
    ['Glad 28 oz Rectangular Food Storage Containers 40 pc', 'food_storage'],
    ['Glad Scented Pet Waste Bags - 90 Ct', 'pet_waste'],
    ['Spotty Earth Conscious Dog Waste Bags - 120 Ct', 'pet_waste'],
    ['Fresh Step Scented Drawstring Litter Box Liners - 7 Ct', 'pet_waste'],
    ['Van Ness Extra Giant Drawstring Cat Pan Liners - 6 Ct', 'pet_waste'],
    ['Royal Pet Scoop Bags-To-Go Black Handle Tie Waste Pickup Bags - 50 Ct', 'pet_waste'],
    ['Geckobrands 10L Waterproof Drawstring Backpack', 'other_bag'],
    ['Quikrete Tube Sand Bags 60 lbs', 'other_bag'],
    ['Craftsman 12 Gal Dust Collection Bags - 2 Pk', 'other_bag'],
    ['Husky 18 in. Tool Bag', 'other_bag'],
    ['TerraKing 54 cu ft Standard Leaf Bag', 'other_bag'],
    ['Reliance Double Doodie Waste Bags w/ Bio-Gel - 6 Pk', 'other_bag'],
    ['Twist Ties (1000-Count)', 'accessory'],
    ['Twist Ties for Trash Bags (100-Count)', 'accessory'],
    ['Trash Bag Twist Ties, 4 in. (500-Count)', 'accessory'],
    ['Leaf Bag Funnel', 'bag_holder'],
    ['Trash Can Deodorizer Discs', 'accessory'],
    ['Rubbermaid Roughneck 32 Gal. Trash Can', 'trash_can'],
    ['Sterilite 13 Gal White Touch Top Wastebasket', 'trash_can'],
    ['18 Gal. Recycling Bin', 'trash_can'],
    ['High Road Hanging Trash Bag, Black', 'trash_can'],
    ['Rubbermaid Large Black Headrest Litter Bag', 'trash_can'],
    ['Lid for 32 Gal. Trash Can', 'trash_can'],
    ['Brute Trash Can Dolly', 'trash_can'],
    ['Trash Bag Holder for Cabinet Door', 'bag_holder'],
    ['Eskimo E-Hub Waste Bag Holder', 'bag_holder'],
    ['Lawn and Leaf Bag Frame', 'bag_holder'],
    ['Glad Clean & Go Waste Bag Dispenser + Sanitizing Spray', 'bag_holder'],
    ['Fun World 32 Gal Pumpkin Lawn Bag', 'decoration'],
    ['Halloween Jack-O-Lantern Leaf Bags (3-Pack)', 'decoration'],
    ['InSinkErator Badger 5 1/2 HP Garbage Disposal', 'other_product'],
    ['15 in. Built-In Trash Compactor', 'other_product'],
    ['Trash Grabber Reacher', 'other_product'],
  ])('sets aside %s as %s', (title, reason) => {
    expect(decideScope(title, false)).toBe(reason)
  })

  it('sets aside a pack of several capacities', () => {
    expect(decideScope('4 Gal. and 8 Gal. Trash Bags (60-Count)', true)).toBe('multi_size')
  })
})
