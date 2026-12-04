import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { confirmRunStart } from './run-start'

/**
 * Matching and its review page, end to end. The test writes its own Lowe's
 * price sheet into the throwaway data folder; the Home Depot side is the
 * three products of the saved responses. No adjudicator is configured, so a
 * pair the rules cannot settle waits for a person.
 */

const RUN_TIMEOUT_MS = 60_000
const IMPORT_FOLDER = path.join('data', 'e2e', 'import', 'lowes')
const HEADER = 'observed_date,store_number,item_number,product_url,title,brand,model_number,upc,price,was_price,in_stock'
const row = (item: string, title: string, model: string, price: string): string =>
  `2026-11-24,1234,${item},https://www.lowes.com/pd/test/${item},${title},Energizer,${model},,${price},,yes`

const SAME_ITEM = 'Energizer MAX Alkaline AA Batteries (36-Pack)'
const OTHER_PACK = 'Energizer MAX Alkaline AA Batteries (8-Pack)'
const NO_LINE = 'Energizer Alkaline AA Batteries (12-Pack)'
const THEIRS = 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries'

test.describe.configure({ mode: 'serial' })

async function runPipeline(page: Page): Promise<void> {
  await page.goto('/')
  const before = (await page.getByRole('status').textContent()) ?? ''
  const runId = String(Number(/Run (\d+)/.exec(before)?.[1] ?? '0') + 1)
  await page.getByRole('button', { name: /^Start (new )?run$/ }).click()
  await confirmRunStart(page)
  await expect(page.getByRole('status')).toContainText(`Run ${runId}: Succeeded`, { timeout: RUN_TIMEOUT_MS })
}

const escaped = (text: string): string => text.replace(/[()]/g, '\\$&')
/** The card of one pair: our product and, by default, the competitor's Energizer 36-pack. */
const pair = (page: Page, ours: string, theirs: string = THEIRS) => page.getByRole('article', { name: new RegExp(`^${escaped(ours)} and ${escaped(theirs)}`) })

test('a run pairs our products with the competitor\'s and says what it found', async ({ page }) => {
  mkdirSync(IMPORT_FOLDER, { recursive: true })
  writeFileSync(path.join(IMPORT_FOLDER, 'week-3-matching.csv'), [HEADER, row('910001', SAME_ITEM, 'E91SBP36H', '24.98'), row('910002', OTHER_PACK, 'E91BP8', '8.98'), row('910003', NO_LINE, '', '10.98')].join('\n'))
  await runPipeline(page)
  await expect(page.getByRole('listitem', { name: 'Match: Done' })).toBeVisible()

  await page.getByRole('link', { name: /^Details of run \d+$/ }).first().click()
  const matchJob = page.getByRole('region', { name: 'Jobs' }).getByRole('row').filter({ hasText: 'Waiting for review: 1' })
  await expect(matchJob).toContainText('Done')
  await expect(matchJob).toContainText('Same item: 1')
  await expect(matchJob).toContainText('Review: no adjudicator was available: 1')
})

test('the review queue shows a pair side by side, and a decision takes it off the queue', async ({ page }) => {
  await page.goto('/matches')
  await expect(page.getByRole('navigation', { name: 'Match lists' }).getByRole('link', { name: /^To review \(1\)$/ })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('status')).toHaveText('1 pair')
  const card = pair(page, NO_LINE)
  await expect(card.getByRole('heading', { level: 2 })).toContainText('Not settled')
  await expect(card.getByRole('heading', { level: 2 })).toContainText('Waiting for review')
  await expect(card).toContainText('The rules could not settle this pair and no adjudicator was available.')
  // Both products, attribute by attribute, with the difference marked.
  const cells = card.getByRole('row').filter({ hasText: 'Cells per pack' }).getByRole('cell')
  await expect(cells).toHaveText(['12', '36', 'Differs'])
  await expect(card.getByRole('row').filter({ hasText: 'Latest price' })).toContainText('$10.98 ($0.92 a cell)')
  await expect(card.getByRole('link', { name: THEIRS })).toBeVisible()

  // Every decision is one form post, counted here to show which actions made one.
  let posts = 0
  page.on('request', (request) => {
    if (request.method() === 'POST') posts += 1
  })

  // Approving needs a kind of match; the refusal says so and nothing is stored.
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(card.getByRole('alert')).toHaveText('Choose what kind of match this is before approving it')

  await card.getByLabel('This pair is').selectOption({ label: 'Same product, another pack size' })
  await card.getByLabel('Note (optional)').fill('Plain Energizer alkaline on both sites')
  // Enter in the note decides nothing: a pair is approved or rejected only by its button.
  await card.getByLabel('Note (optional)').press('Enter')
  await card.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('status')).toHaveText('Nothing is waiting for review.')
  // The refused approval and the real one, and nothing for Enter.
  expect(posts).toBe(2)
  await expect(page.getByRole('link', { name: /^To review \(0\)$/ })).toBeVisible()
})

test('an automatically accepted pair can be audited, and a rejection survives the next run', async ({ page }) => {
  await page.goto('/matches?view=audit')
  await expect(page.getByRole('status')).toHaveText('2 pairs')
  const card = pair(page, SAME_ITEM)
  await expect(card.getByRole('heading', { level: 2 })).toContainText('Same item')
  await expect(card.getByRole('heading', { level: 2 })).toContainText('97% sure')
  await expect(card).toContainText('Brand and model number are equal.')
  await expect(pair(page, OTHER_PACK)).toContainText('Their pack holds 4.5 times as many cells as ours.')

  await card.getByLabel('Note (optional)').fill('Audit: wrong on purpose, to test')
  await card.getByRole('button', { name: 'Reject' }).click()
  await expect(page.getByRole('status')).toHaveText('1 pair')
  await expect(pair(page, SAME_ITEM)).toHaveCount(0)

  // Matching again rewrites nothing a person decided.
  await runPipeline(page)
  await page.goto('/matches?view=all')
  const rejected = pair(page, SAME_ITEM)
  await expect(rejected.getByRole('heading', { level: 2 })).toContainText('Rejected')
  await expect(rejected).toContainText('Note: Audit: wrong on purpose, to test')
  const approved = pair(page, NO_LINE).getByRole('heading', { level: 2 })
  await expect(approved).toContainText('Approved')
  // A person decided this pair, so no estimate stands beside the decision ("0% sure" used to).
  await expect(approved).not.toContainText(/\d+% sure/)
  await expect(rejected.getByRole('heading', { level: 2 })).not.toContainText(/\d+% sure/)
  await page.goto('/matches?view=audit')
  await expect(page.getByRole('status')).toHaveText('1 pair')
})

test('a product lists its matches, and each links to its evidence', async ({ page }) => {
  await page.goto('/matches?view=all')
  await pair(page, NO_LINE).getByRole('link', { name: NO_LINE }).click()
  await expect(page).toHaveURL(/\/products\?product=\d+#product-detail$/)
  const detail = page.getByRole('region', { name: NO_LINE })
  const matches = detail.getByRole('table', { name: 'Matches' })
  // The header, the pair a person approved, and the two other brands it is comparable with.
  await expect(matches.getByRole('row')).toHaveCount(4)
  const approved = matches.getByRole('row').filter({ hasText: THEIRS })
  await expect(approved).toContainText('Same product, another pack size')
  await expect(approved).toContainText('Approved')
  await expect(matches.getByRole('row').filter({ hasText: 'Another brand, comparable' })).toHaveCount(2)
  await matches.getByRole('link', { name: THEIRS }).click()
  await expect(page).toHaveURL(/\/matches\?view=all&match=\d+$/)
  await expect(page.getByRole('status')).toHaveText('1 pair')
  await expect(page.getByText('Showing only one pair.')).toBeVisible()
  await page.getByRole('link', { name: 'Show the whole list' }).click()
  await expect(page).toHaveURL(/\/matches\?view=all$/)
})

test('an address that is not valid falls back to the review queue', async ({ page }) => {
  for (const address of ['/matches?view=%3Cscript%3E&match=abc', '/matches?match=1%20or%201=1&product=-2']) {
    await page.goto(address)
    await expect(page.getByRole('link', { name: /^To review \(\d+\)$/ })).toHaveAttribute('aria-current', 'page')
  }
})

test('the golden set is drawn once, and a product is labelled by hand', async ({ page }) => {
  await page.goto('/matches')
  await page.getByRole('link', { name: 'Golden set' }).click()
  await expect(page).toHaveURL(/\/matches\/golden$/)
  await expect(page.getByRole('heading', { level: 2, name: 'No sample drawn yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Draw the sample' }).click()
  const status = page.getByRole('status')
  await expect(status).toContainText(/^0 of \d+ products labelled\. 0 of 30 near misses marked\.$/)

  // Open one product by name: its candidates are their products of the same brand or size, and none is pre-chosen as a match.
  await page.getByRole('navigation', { name: 'Products to label' }).getByRole('link', { name: SAME_ITEM }).click()
  await expect(page.getByRole('heading', { level: 2, name: SAME_ITEM })).toBeVisible()
  const form = page.getByRole('form', { name: `Label the candidates for ${SAME_ITEM}` })
  const theirs = form.getByRole('row').filter({ hasText: THEIRS })
  await expect(theirs.getByRole('radio', { name: 'Neither', exact: true })).toBeChecked()
  // Both model numbers are on the page: two lines of one brand can share a size and a title.
  await expect(page.getByText(/Ours, item 910001 · model E91SBP36H · /)).toBeVisible()
  await expect(theirs).toContainText('Model E91SBP36H')
  await theirs.getByRole('radio', { name: 'Same item' }).check()
  const other = form.getByRole('row').filter({ hasText: 'Coppertop' })
  await other.getByRole('radio', { name: 'Neither, but a near miss' }).check()
  await form.getByRole('button', { name: 'Save these labels' }).click()
  await expect(status).toContainText(/^1 of \d+ products labelled\. 1 of 30 near misses marked\.$/)
  await expect(page.getByRole('navigation', { name: 'Products to label' }).getByRole('listitem').filter({ hasText: SAME_ITEM })).toContainText('Labelled')

  // The labels are still there on a fresh load, and an address that is not a product number is ignored.
  await page.reload()
  await expect(form.getByRole('row').filter({ hasText: THEIRS }).getByRole('radio', { name: 'Same item' })).toBeChecked()
  await page.goto('/matches/golden?product=abc')
  await expect(status).toContainText(/^1 of \d+ products labelled\./)
  await expect(page.getByRole('button', { name: 'Draw the sample' })).toHaveCount(0)

  // A product entered without a model number says so.
  await page.getByRole('navigation', { name: 'Products to label' }).getByRole('link', { name: NO_LINE }).click()
  await expect(page.getByText(/Ours, item 910003 · no model number · /)).toBeVisible()
})
