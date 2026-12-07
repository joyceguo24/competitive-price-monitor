import { describe, expect, it } from 'vitest'
import { detailsOfTitle, findColour, findMaterial, findScent, findThicknessMil } from './details'

describe('detailsOfTitle', () => {
  it.each([
    ['Glad 13 Gal Tall Kitchen Drawstring Mediterranean Lavender Odor Shield Trash Bags - 110 Ct', { scent: 'mediterranean lavender' }],
    ['Color Scents 8 Gal Vanilla Flower Scent Medium Twist Tie Trash Bags, Yellow - 45 Ct', { scent: 'vanilla flower', colour: 'yellow' }],
    ['Iron Hold 42 Gal Black Heavy Duty Contractor Wing Tie Trash Bags 3 Mil - 20 Ct', { thickness_mil: '3', colour: 'black' }],
    ['Glad 100 Ct 13 Gallon Force Flex Fragrance Free Draw String', { scent: 'unscented' }],
    ['30 Gal. Paper Lawn and Leaf Bags (5-Count)', { material: 'paper' }],
    ['Hefty 13 Gal Ultra Strong Blackout Trash Bags - 40 Ct', { colour: 'black' }],
    ['42 Gal. 1.5-Mil Clear Contractor Bags', { thickness_mil: '1.5', colour: 'clear' }],
    ['Kitchen Bags .9 mil Gray', { thickness_mil: '0.9', colour: 'grey' }],
    ['Rough Stuff 42 Gal Heavy Duty Contractor Plastic Garbage Trash Bags - 20 Ct', { material: 'plastic' }],
    ['13 Gal. Tall Kitchen Drawstring Trash Bags (110-Count)', {}],
  ])('reads %s', (title, expected) => {
    expect(detailsOfTitle(title)).toEqual(expected)
  })
})

describe('findScent', () => {
  it.each([
    ['Ultra Strong Tall Kitchen, Lavender and Sweet Vanilla Scent', 'lavender and sweet vanilla'],
    ['OdorShield with Febreze Fresh Clean', 'fresh clean'],
    ['30 Gallon Force Flex Mountain Air Clorox Odor Shield', 'mountain air'],
    ['8 Gallon Lemon Fresh Clorox Odor Shield', 'lemon'],
    ['Tall Kitchen Drawstring Gain Original Odor Shield', 'gain original'],
    ['Force Flex Pine-Sol Scented', 'pine-sol'],
    ['Ultra Strong Fabuloso Trash Bags', 'fabuloso'],
    ['Citrus Zest Tall Kitchen Drawstring Bags', 'citrus'],
    ['Hawaiian OdorShield Tall Kitchen Bags', 'hawaiian'],
    ['Lavender OdorShield Tall Kitchen Bags', 'lavender'],
    ['Clean Burst Kitchen Bags', 'clean burst'],
    ['Kitchen Bags with Clorox', 'clorox'],
    ['Kitchen Bags with Febreze', 'febreze'],
    ['Tall Kitchen Fresh Scent Trash Bags', 'fresh'],
    ['Hefty Ultra Strong Scented Trash Bags', 'scented'],
    ['Unscented', 'unscented'],
    ['None', 'unscented'],
  ])('reads %s', (text, expected) => {
    expect(findScent(text)).toBe(expected)
  })

  it('reads no scent from a title naming none', () => {
    expect(findScent('42 Gal. Contractor Bags')).toBeNull()
  })
})

describe('the other details', () => {
  it('reads a colour, a material and a thickness, or nothing', () => {
    expect(findColour('Blue Tint Recycling Bags')).toBe('blue')
    expect(findColour('Brown Paper Bags')).toBe('brown')
    expect(findColour('Green Bags')).toBe('green')
    expect(findColour('Translucent Bags')).toBe('clear')
    expect(findColour('Kitchen Bags')).toBeNull()
    expect(findMaterial('Compostable Kitchen Bags')).toBe('compostable')
    expect(findMaterial('Kitchen Bags')).toBeNull()
    expect(findThicknessMil('3')).toBe('3')
    expect(findThicknessMil('0.90')).toBe('0.9')
    expect(findThicknessMil('.78 mil')).toBe('0.78')
    expect(findThicknessMil('Contractor Bags 33 in.')).toBeNull()
    expect(findThicknessMil('0')).toBeNull()
  })
})
