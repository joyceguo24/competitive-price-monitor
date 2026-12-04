/**
 * A unit with its indefinite article: "a cell", "a bag", "an item". Read by
 * the first letter, which gives the right sound for every unit a profile
 * names (`ProfileLabels.unit`).
 */
export const withArticle = (noun: string): string => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`

/** The same at the start of a sentence: "A cell", "An item". */
export const withArticleFirst = (noun: string): string => {
  const phrase = withArticle(noun)
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}`
}
