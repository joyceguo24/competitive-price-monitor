/**
 * What a run may spend from the data API, as the start dialog says it. This
 * module is safe for the browser: the figures come from the server as plain
 * numbers, and nothing here reads the settings.
 */
export type CallFacts = Readonly<{ pagesPerSearch: number; productCallsPerRun: number; monthlyBudget: number }>

const calls = (count: number): string => `${count} ${count === 1 ? 'call' : 'calls'}`

/** The facts as upper bounds: a search may stop sooner, and a run may need fewer product calls. */
export function callFactsText(facts: CallFacts): string {
  const products = facts.productCallsPerRun === 0 ? '' : `, and a run makes up to ${facts.productCallsPerRun} product ${facts.productCallsPerRun === 1 ? 'call' : 'calls'}`
  return `Each search takes up to ${calls(facts.pagesPerSearch)}${products}, from a budget of ${calls(facts.monthlyBudget)} a month.`
}
