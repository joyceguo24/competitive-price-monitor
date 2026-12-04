import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { confirmRunStart } from './run-start'

/**
 * Comparing and recommending, end to end. The test writes its own Lowe's
 * price sheet into the throwaway data folder; the Home Depot side is the
 * three products of the saved responses, whose prices are stamped with the
 * moment of the run. Two prices are compared only when they were read within
 * three days of each other, so the sheet is dated yesterday, not a fixed day.
 */

const RUN_TIMEOUT_MS = 60_000
const DAY_MS = 86_400_000
const IMPORT_FOLDER = path.join('data', 'e2e', 'import', 'lowes')
const HEADER = 'observed_date,store_number,item_number,product_url,title,brand,model_number,upc,price,was_price,in_stock'
const YESTERDAY = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10)
const row = (item: string, title: string, upc: string, price: string): string => `${YESTERDAY},1234,${item},https://www.lowes.com/pd/test/${item},${title},Energizer,,${upc},${price},,yes`

/** The competitor sells this very item at $15.87, a promotion on $21.87: the barcodes are equal. */
const SAME_ITEM = 'Energizer MAX Alkaline AA Batteries 36 Count'
/** The competitor's 36-pack at $15.87 is $10.58 for 24 cells. */
const OTHER_PACK = 'Energizer MAX Alkaline AA Batteries (24-Pack)'
const THEIRS = 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries'
const THEIR_BARCODE = '039800068194'

test.describe.configure({ mode: 'serial' })

/** Starts a run and waits for it to end. Returns its number. */
async function runPipeline(page: Page): Promise<string> {
  await page.goto('/')
  const before = (await page.getByRole('status').textContent()) ?? ''
  const runId = String(Number(/Run (\d+)/.exec(before)?.[1] ?? '0') + 1)
  await page.getByRole('button', { name: /^Start (new )?run$/ }).click()
  await confirmRunStart(page)
  await expect(page.getByRole('status')).toContainText(`Run ${runId}: Succeeded`, { timeout: RUN_TIMEOUT_MS })
  return runId
}

let runId = ''

test('a run compares our prices with the competitor\'s and says what it found', async ({ page }) => {
  mkdirSync(IMPORT_FOLDER, { recursive: true })
  writeFileSync(path.join(IMPORT_FOLDER, 'week-4-pricing.csv'), [HEADER, row('930001', SAME_ITEM, THEIR_BARCODE, '17.98'), row('930002', OTHER_PACK, '', '9.98')].join('\n'))
  runId = await runPipeline(page)
  await expect(page.getByRole('listitem', { name: 'Compare: Done' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Recommend: Done' })).toBeVisible()

  await page.getByRole('link', { name: `Details of run ${runId}` }).click()
  const jobs = page.getByRole('region', { name: 'Jobs' })
  const compared = jobs.getByRole('row').filter({ hasText: 'Compared: same product, both prices usable: 2' })
  await expect(compared).toContainText('Done')
  await expect(compared).toContainText('We are cheaper: 1')
  await expect(compared).toContainText('We are dearer: 1')
  // One cut a strategy: the same item is dearer than the competitor's under both.
  const priced = jobs.getByRole('row').filter({ hasText: 'Strategies applied: 2' })
  await expect(priced).toContainText('Price cuts: 2')
  // The counts rest on simulated costs, and the page says so beside them. These prices come from a sheet, so they are not called made up.
  await expect(priced.getByRole('note')).toHaveText('Simulated: costs are made up, so the margin floor behind these counts is illustrative.')
  await expect(compared.getByRole('note')).toHaveCount(0)
})

test('the compare page shows the figures, the same-item figures beside them, and every product with its gap', async ({ page }) => {
  await page.goto('/compare')
  await expect(page.getByText(new RegExp(`^Run ${runId} · Batteries · prices as of `))).toBeVisible()
  await expect(page.getByRole('link', { name: 'Run details' })).toHaveAttribute('href', `/runs/${runId}`)
  // Weekly units are made up, and the page says so wherever a figure rests on them.
  await expect(page.getByRole('note')).toContainText('Weekly units are simulated')

  const figures = page.getByRole('region', { name: 'Against The Home Depot' })
  // (17.98 + 9.98) / (15.87 + 10.58) = 1.057; the same item alone: 17.98 / 15.87 = 1.133.
  const index = figures.getByRole('region', { name: 'Price index' })
  await expect(index).toContainText('105.7')
  await expect(index).toContainText('Same item only: 113.3 (1 product)')
  await expect(index.getByText('Simulated')).toHaveCount(2)
  await expect(figures.getByRole('region', { name: 'Win rate' })).toContainText('50%')
  await expect(figures.getByRole('region', { name: 'Win rate' })).toContainText('Same item only: 0% cheaper (0 of 1)')
  await expect(figures.getByRole('region', { name: 'Coverage' })).toContainText('Same item only: 1 product')
  await expect(figures.getByRole('region', { name: 'Matches' })).toContainText(/Same item: 1 · Another pack size: \d+/)

  const lists = page.getByRole('navigation', { name: 'Comparison lists' })
  await expect(lists.getByRole('link', { name: /^All \(\d+\)$/ })).toHaveAttribute('aria-current', 'page')
  await expect(lists.getByRole('link', { name: 'Compared (2)' })).toBeVisible()
  await expect(lists.getByRole('link', { name: 'We are cheaper (1)' })).toBeVisible()

  // Dearest first: the same item leads the table.
  const table = page.getByRole('table', { name: /^Our products against/ })
  const first = table.getByRole('row').nth(1)
  await expect(first.getByRole('rowheader')).toContainText(SAME_ITEM)
  await expect(first.getByRole('rowheader')).toContainText('Item 930001 · 36-pack')
  await expect(first.getByRole('cell')).toHaveText([new RegExp(`${THEIRS.replace(/[()]/g, '\\$&')}.*36-pack · Same item`), '$17.98', /^\$15\.87\s*was \$21\.87$/, '$15.87', /^\+\$2\.11\s*\+13\.3%$/, /^We are dearer\s*Competitor on promotion$/])

  await lists.getByRole('link', { name: 'We are cheaper (1)' }).click()
  await expect(page).toHaveURL(/\/compare\?view=cheaper$/)
  await expect(page.getByRole('status')).toHaveText('1 product')
  const cheaper = table.getByRole('row').nth(1)
  await expect(cheaper.getByRole('rowheader')).toContainText(OTHER_PACK)
  await expect(cheaper.getByRole('cell')).toHaveText([/36-pack · Same product, another pack size/, '$9.98', /^\$15\.87\s*was \$21\.87$/, '$10.58', /^-\$0\.60\s*-5\.7%$/, /^We are cheaper/])
  await cheaper.getByRole('link', { name: 'Same product, another pack size' }).click()
  await expect(page).toHaveURL(/\/matches\?view=all&match=\d+$/)
  await expect(page.getByRole('status')).toHaveText('1 pair')

  // A product that was not compared says why.
  await page.goto('/compare?view=not_compared&sort=title')
  await expect(page.getByRole('navigation', { name: 'Order of the rows' }).getByRole('link', { name: 'By product name' })).toHaveAttribute('aria-current', 'true')
  await expect(table.getByRole('row').filter({ hasText: 'Testcell Alkaline 9V 2-Pack' })).toContainText('No accepted match at the competitor')
})

test('an address that is not valid falls back to the whole comparison of the newest run', async ({ page }) => {
  for (const address of ['/compare?view=%3Cscript%3E&sort=1%20or%201=1&page=-3', '/compare?page=9999999999&run=abc']) {
    await page.goto(address)
    await expect(page.getByRole('navigation', { name: 'Comparison lists' }).getByRole('link', { name: /^All \(\d+\)$/ })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByText(new RegExp(`^Run ${runId} · `))).toBeVisible()
  }
  await page.goto('/compare?run=999999')
  await expect(page.getByText('Run 999999 has not been compared.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'No comparisons yet' })).toBeVisible()
  await page.getByRole('link', { name: 'Show the newest compared run' }).click()
  await expect(page).toHaveURL(/\/compare$/)
})

test('the recommendations page prices each product under the chosen strategy and marks what is simulated', async ({ page }) => {
  await page.goto('/recommendations')
  await expect(page.getByRole('note')).toContainText('Costs and weekly units are simulated')
  const strategies = page.getByRole('region', { name: 'Strategy' })
  await expect(strategies.getByRole('listitem')).toHaveCount(2)
  const match = strategies.getByRole('link', { name: /^Match/ })
  await expect(match).toHaveAttribute('aria-current', 'true')
  await expect(match).toContainText('Match the competitor’s price')
  await expect(match).toContainText(/Weekly margin if every change is made: [+-]?\$[\d,]+\.\d\dSimulated/)
  // The seeded strategies act on the same item only: the other pack is compared and moves no price, and the page says so beside the strategy.
  await expect(match).toContainText('1 price holds because its only match is another pack size or a comparable product, which this strategy does not act on.')
  await expect(match).not.toContainText('rests on a match with another pack size')
  await expect(strategies).toContainText('It assumes sales do not respond to price, and the weekly units are simulated.')

  // Starts on the changes, largest weekly effect first.
  const lists = page.getByRole('navigation', { name: 'Recommendation lists' })
  await expect(lists.getByRole('link', { name: /^Changes \(\d+\)$/ })).toHaveAttribute('aria-current', 'page')
  await lists.getByRole('link', { name: 'Cuts (1)' }).click()
  await expect(page).toHaveURL(/view=decrease/)
  const table = page.getByRole('table', { name: /^Recommended prices/ })
  await expect(table.getByRole('columnheader', { name: /Margin before and after/ })).toContainText('Simulated')
  await expect(table.getByRole('columnheader', { name: /Weekly margin/ })).toContainText('Simulated')
  const cut = table.getByRole('row').nth(1)
  await expect(cut.getByRole('rowheader')).toContainText(SAME_ITEM)
  // Matching $15.87 lands on the nearest allowed ending, $15.97.
  await expect(cut.getByRole('cell')).toHaveText(['$17.98', '$15.87', /^\$15\.97\s*-\$2\.01$/, /^Cut\s*Matches the competitor$/, /^\d+(\.\d)?% → \d+(\.\d)?%$/, /^-\$[\d,]+\.\d\d$/, /Price ending: \$15\.87 → \$15\.97/])

  // The other strategy is its own address, and undercuts by 5%.
  await strategies.getByRole('link', { name: /^Beat by 5%/ }).click()
  await expect(page).toHaveURL(/strategy=\d+/)
  await expect(strategies.getByRole('link', { name: /^Beat by 5%/ })).toHaveAttribute('aria-current', 'true')
  await expect(table.getByRole('row').filter({ hasText: SAME_ITEM })).toContainText('Beats the competitor')

  // A column heading orders the table, in the address.
  await page.goto('/recommendations?view=all')
  await table.getByRole('columnheader', { name: 'Product' }).getByRole('link').click()
  await expect(page).toHaveURL(/sort=title/)
  await expect(table.getByRole('columnheader', { name: 'Product' })).toHaveAttribute('aria-sort', 'ascending')
})

test('a row opens its full derivation', async ({ page }) => {
  await page.goto('/recommendations?view=decrease')
  const table = page.getByRole('table', { name: /^Recommended prices/ })
  await table.getByRole('link', { name: SAME_ITEM }).click()
  await expect(page).toHaveURL(/open=\d+#recommendation-detail$/)
  const detail = page.getByRole('region', { name: SAME_ITEM })
  // Their price for the same 36 cells is $15.87, and $15.97 is the allowed ending the price can rest on.
  // The panel can cover the page's own note, so it says itself what rests on made-up costs.
  await expect(detail).toContainText('Costs and weekly units are simulated, so the margin floor, the margins and the weekly figure here are illustrative.')
  await expect(detail).toContainText('The strategy aims at $15.87.')
  await expect(detail).toContainText('Price ending: $15.87 becomes $15.97.')
  await expect(detail).toContainText('Cut from $17.98 to $15.97, -$2.01 (-11.2%): matches the competitor.')
  await expect(detail).toContainText('The competitor’s price is a promotion.')
  await expect(detail).toContainText('Price sheet lowes/week-4-pricing.csv')
  await expect(detail).toContainText('Gap+$2.11 (+13.3%): we are dearer')
  await expect(detail).toContainText('Margin floor15% of the price')
  // The two settings that say which comparisons may move a price.
  await expect(detail).toContainText('Acts onSame item')
  await expect(detail).toContainText('A competitor price in doubtHolds ours')
  await expect(detail.getByRole('heading', { level: 3, name: /Cost and margin/ })).toContainText('Simulated')
  await expect(detail).toContainText(/Unit cost used\$\d+\.\d\d/)
  await expect(detail.getByRole('link', { name: THEIRS })).toHaveAttribute('href', /\/products\?product=\d+#product-detail$/)
  await expect(table.getByRole('row').filter({ hasText: SAME_ITEM })).toHaveAttribute('aria-current', 'true')

  await detail.getByRole('link', { name: 'Close' }).click()
  await expect(page).not.toHaveURL(/open=/)
  await expect(page.getByRole('region', { name: SAME_ITEM })).toHaveCount(0)

  // The other pack holds, and says why: a larger pack costs less a cell, so its price is shown and moves none of ours.
  await page.goto('/recommendations?view=hold&sort=title')
  const held = table.getByRole('row').filter({ hasText: OTHER_PACK })
  await expect(held.getByRole('cell')).toHaveText(['$9.98', '$10.58', '$9.98', /^Hold\s*Matched only in another pack size, which this strategy does not act on$/, /^\d+(\.\d)?%$/, '$0.00', ''])
  await held.getByRole('link', { name: OTHER_PACK }).click()
  const holding = page.getByRole('region', { name: OTHER_PACK })
  await expect(holding).toContainText('The strategy set no price to aim at: matched only in another pack size, which this strategy does not act on.')
  await expect(holding).toContainText('Hold at $9.98: matched only in another pack size, which this strategy does not act on.')
  // Their 36-pack at $15.87 is $10.58 for our 24: the comparison is all there, it only moves nothing.
  await expect(holding).toContainText('Their pack holds 1.5 times as many cells as ours.')
  await expect(holding).toContainText('Gap-$0.60 (-5.7%): we are cheaper')
  await expect(holding).not.toContainText('Rests on another pack size of the product.')

  // A row of another strategy, or one that does not exist, opens nothing.
  await page.goto('/recommendations?open=999999')
  await expect(page.locator('#recommendation-detail')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Recommendation lists' })).toBeVisible()
})

test('another row opens in the same panel, and Escape gives the focus back to the row that opened it', async ({ page }) => {
  await page.goto('/recommendations?view=all&sort=title')
  const table = page.getByRole('table', { name: /^Recommended prices/ })
  await table.getByRole('link', { name: SAME_ITEM }).click()
  await expect(page.getByRole('region', { name: SAME_ITEM })).toBeFocused()
  // The table stays usable beside the panel: the next row opens without closing the first.
  const other = table.getByRole('link', { name: OTHER_PACK })
  await other.click()
  const panel = page.getByRole('region', { name: OTHER_PACK })
  await expect(panel).toBeFocused()
  await expect(page.getByRole('region', { name: SAME_ITEM })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(page).not.toHaveURL(/open=/)
  await expect(other).toBeFocused()
})

test('the recommendations download as a CSV file that names what is simulated', async ({ page, request }) => {
  await page.goto('/recommendations')
  const link = page.getByRole('link', { name: 'Download every row of Match as a CSV file' })
  const href = (await link.getAttribute('href')) ?? ''
  expect(href).toMatch(new RegExp(`^/api/recommendations/export\\?run=${runId}&strategy=\\d+$`))

  const file = await request.get(href)
  expect(file.status()).toBe(200)
  expect(file.headers()['content-type']).toBe('text/csv; charset=utf-8')
  expect(file.headers()['content-disposition']).toBe(`attachment; filename="recommendations-run-${runId}-match-simulated-costs.csv"`)
  expect(file.headers()['cache-control']).toBe('no-store')
  const lines = (await file.text()).trim().split('\n')
  expect(lines[0]).toContain('data_basis,run_id,prices_as_of,strategy,item_number')
  expect(lines[0]).toContain('unit_cost_simulated,margin_before_pct_simulated,margin_after_pct_simulated,weekly_units_simulated,weekly_margin_change_simulated')
  const cut = lines.find((line) => line.includes(',930001,')) ?? ''
  expect(cut).toContain(`recorded price and simulated cost,${runId},`)
  expect(cut).toContain(',17.98,The Home Depot,100232088,')
  expect(cut).toContain(',exact,15.87,15.87,15.87,15.97,-2.01,decrease,match_competitor,Matches the competitor,price_ending 15.87>15.97,')
  // The other pack is written out with its comparison and the reason it moves nothing.
  const held = lines.find((line) => line.includes(',930002,')) ?? ''
  expect(held).toContain(',equivalent,15.87,10.58,,9.98,0.00,hold,match_type_not_allowed,"Matched only in another pack size, which this strategy does not act on",')

  const invalid = await request.get('/api/recommendations/export?run=abc&strategy=1')
  expect(invalid.status()).toBe(400)
  expect(await invalid.json()).toEqual({ success: false, error: 'That run or strategy number is not valid' })
  const missing = await request.get('/api/recommendations/export?run=999999&strategy=1')
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toEqual({ success: false, error: 'That run has not been compared' })
  const unpriced = await request.get(`/api/recommendations/export?run=${runId}&strategy=999999`)
  expect(unpriced.status()).toBe(404)
  expect(await unpriced.json()).toEqual({ success: false, error: 'That run was not priced under that strategy' })
  const foreign = await request.get(href, { headers: { host: 'evil.example:3210' }, maxRedirects: 0 })
  expect(foreign.status()).toBe(403)
})
