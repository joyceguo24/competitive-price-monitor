import { describe, expect, it } from 'vitest'
import { withArticle, withArticleFirst } from './articles'

describe('a unit with its article', () => {
  it('says "a" before a consonant and "an" before a vowel, for every unit the profiles name', () => {
    expect(['cell', 'bag', 'bulb', 'item'].map(withArticle)).toEqual(['a cell', 'a bag', 'a bulb', 'an item'])
  })

  it('starts a sentence with a capital', () => {
    expect(withArticleFirst('cell')).toBe('A cell')
    expect(withArticleFirst('item')).toBe('An item')
  })
})
