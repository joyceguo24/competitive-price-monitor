import { describe, expect, it } from 'vitest'
import { closureOfType, findClosure } from './closure'

describe('findClosure', () => {
  it.each([
    ['13 Gal. Tall Kitchen Drawstring Trash Bags', 'drawstring'],
    ['Glad 100 Ct 13 Gallon Force Flex Fragrance Free Draw String', 'drawstring'],
    ['Glad 50 Ct 30 Gallon Force Flex Mountain Air Clorox Odor Shield Draw Sring', 'drawstring'],
    ['Kitchen Bags with Draw-Tape', 'drawstring'],
    ['Hefty Cinch Sak 13 Gal. Kitchen Bags', 'drawstring'],
    ['Essential Everyday 13 Gal Tall Kitchen Flap Top Trash Bags - 80 Ct', 'flap_tie'],
    ['30 Gal Trash Bags w/ Flap Tie Closure - 10 Ct', 'flap_tie'],
    ['Glad 13 Gal Kitchen Quick-Tie Bags - 80 Ct', 'flap_tie'],
    ['Iron Hold 42 Gal Black Heavy Duty Contractor Wing Tie Trash Bags - 20 Ct', 'flap_tie'],
    ['13 Gal. Handle-Tie Trash Bags', 'handle_tie'],
    ['Color Scents 8 Gal Vanilla Flower Scent Medium Twist Tie Trash Bags', 'twist_tie'],
    ['42 Gal. Contractor Bags with Ties (20-Count)', 'twist_tie'],
    ['Contractor Bags w/ Ties', 'twist_tie'],
    ['Contractor Bags, Ties Included', 'twist_tie'],
    ['33 Gal. Flat Top Trash Bags', 'none'],
    ['None', 'none'],
    ['Flat', 'none'],
    ['No Closure', 'none'],
  ])('reads %s', (text, expected) => {
    expect(findClosure(text)).toBe(expected)
  })

  it.each(['42 Gal. Contractor Bags (32-Count)', 'Hefty 13 Gal Ultra Strong Scented Trash Bags - 80 Ct', 'N/A'])('names no closure in %s', (text) => {
    expect(findClosure(text)).toBeNull()
  })
})

describe('closureOfType', () => {
  it('gives a paper lawn bag no closure, and says nothing for any other type', () => {
    expect(closureOfType('paper_lawn')).toBe('none')
    expect(closureOfType('contractor')).toBeNull()
    expect(closureOfType('unknown')).toBeNull()
  })
})
