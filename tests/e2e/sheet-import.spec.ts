import { execFile } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { confirmRunStart } from './run-start'

/**
 * Importing a hand-entered Lowe's price sheet, end to end. The sheet is
 * written by the test into the throwaway data folder; its links are never
 * opened, so nothing here reaches lowes.com.
 */

const RUN_TIMEOUT_MS = 60_000
/** An idle run page looks again every 10 seconds; the added jobs take well under a second each. */
const ADDED_JOB_TIMEOUT_MS = 20_000
const E2E_DATA_DIR = path.join('data', 'e2e')
const E2E_DATABASE = path.join(E2E_DATA_DIR, 'pricing-e2e.db')
const IMPORT_FOLDER = path.join(E2E_DATA_DIR, 'import', 'lowes')
const HEADER = 'observed_date,store_number,item_number,product_url,title,brand,model_number,upc,price,was_price,in_stock'
const row = (item: string, title: string, price: string, date = '2026-11-17'): string =>
  `${date},1234,${item},https://www.lowes.com/pd/test/${item},${title},Testcell,T-${item},,${price},,yes`

test.describe.configure({ mode: 'serial' })

const saveSheet = (name: string, rows: readonly string[]): void => {
  mkdirSync(IMPORT_FOLDER, { recursive: true })
  writeFileSync(path.join(IMPORT_FOLDER, name), [HEADER, ...rows].join('\n'))
}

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

test('a sheet is imported, and each bad row is shown by line and column', async ({ page }) => {
  saveSheet('week-1.csv', [row('900001', 'Testcell Alkaline AA 8-Pack', '9.98'), row('900002', 'Testcell Alkaline AAA 8-Pack', 'nine'), row('900003', 'Testcell Alkaline 9V 2-Pack', '12.48')])
  const runId = await runPipeline(page)

  const collect = page.getByRole('listitem', { name: 'Collect: Done' })
  await expect(collect).toContainText('Finished with something to check')
  await collect.getByRole('link', { name: 'See the details' }).click()

  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`))
  await expect(page.getByRole('heading', { level: 1, name: 'Run details' })).toBeVisible()
  const sheet = page.getByRole('region', { name: /week-1\.csv/ })
  await expect(sheet).toContainText('3 rows read: 2 imported, 0 already on file, 1 left out.')
  const problem = sheet.getByRole('row').nth(1)
  await expect(problem.getByRole('cell').nth(0)).toHaveText('3')
  await expect(problem.getByRole('cell').nth(1)).toHaveText('price')
  await expect(problem.getByRole('cell').nth(3)).toHaveText('Left out')
  const jobs = page.getByRole('region', { name: 'Jobs' })
  await expect(jobs.getByRole('row').filter({ hasText: 'Reading the responses' }).filter({ hasText: "Lowe's" })).toContainText('Done, with gaps')
  await expect(jobs.getByRole('row').filter({ hasText: 'Reading the responses' }).filter({ hasText: "Lowe's" })).toContainText('Rows imported: 2')
})

test('the products page shows both retailers, and where a Lowe\'s price came from', async ({ page }) => {
  await page.goto('/products')
  await expect(page.getByRole('status')).toHaveText('5 of 5 products')
  await page.getByRole('form', { name: 'Filter products' }).getByLabel('Retailer').selectOption({ label: "Lowe's" })
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('status')).toHaveText('2 of 5 products')

  await page.getByRole('link', { name: 'Testcell Alkaline AA 8-Pack' }).click()
  const detail = page.getByRole('region', { name: 'Testcell Alkaline AA 8-Pack' })
  await expect(detail).toContainText('900001')
  const newest = detail.getByRole('table', { name: 'Price observations, newest first' }).getByRole('row').nth(1)
  await expect(newest).toContainText('$9.98')
  await expect(newest).toContainText('Price sheet')
  // A sheet gives a date and no time.
  await expect(newest.getByRole('cell').first()).toHaveText('Nov 17, 2026')
  await expect(detail.getByRole('link', { name: "Open on the retailer's site" })).toHaveAttribute('href', 'https://www.lowes.com/pd/test/900001')
})

test('importing the same sheet again changes nothing', async ({ page }) => {
  const runId = await runPipeline(page)
  await expect(page.getByRole('listitem', { name: 'Collect: Done' })).not.toContainText('Finished with something to check')
  await page.getByRole('link', { name: `Details of run ${runId}` }).click()
  await expect(page.getByText('This run read no new price sheet.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Jobs' })).toContainText('Sheets already imported: 1')
  await page.goto('/products')
  await expect(page.getByRole('status')).toHaveText('5 of 5 products')
})

test("a second week's sheet adds prices, and flags one that moved a long way", async ({ page }) => {
  saveSheet('week-2.csv', [row('900001', 'Testcell Alkaline AA 8-Pack', '0.99', '2026-11-24'), row('900003', 'Testcell Alkaline 9V 2-Pack', '12.98', '2026-11-24')])
  const runId = await runPipeline(page)
  // Nothing was left out, but a price needs a second look: the step says so and links to the run.
  await page.getByRole('listitem', { name: 'Collect: Done' }).getByRole('link', { name: 'See the details' }).click()
  await expect(page).toHaveURL(new RegExp(`/runs/${runId}$`))
  const sheet = page.getByRole('region', { name: /week-2\.csv/ })
  await expect(sheet).toContainText('2 rows read: 2 imported, 0 already on file, 0 left out. 1 imported price needs checking.')
  await expect(sheet.getByRole('row').nth(1)).toContainText('The price went from $9.98 on 2026-11-17 to $0.99')
  await expect(sheet.getByRole('row').nth(1)).toContainText('Imported, needs checking')

  await page.goto('/products')
  await expect(page.getByRole('status')).toHaveText('5 of 5 products')
  await page.getByRole('link', { name: 'Testcell Alkaline AA 8-Pack' }).click()
  const history = page.getByRole('region', { name: 'Testcell Alkaline AA 8-Pack' }).getByRole('table', { name: 'Price observations, newest first' }).getByRole('row')
  await expect(history).toHaveCount(3)
  await expect(history.nth(1)).toContainText('$0.99')
  await expect(history.nth(1)).toContainText('Needs confirmation')
  await expect(history.nth(2)).not.toContainText('Needs confirmation')
})

test('the page of an ended run follows a job added to it, without a reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: /^Details of run \d+$/ }).first().click()
  await expect(page).toHaveURL(/\/runs\/\d+$/)
  const runId = /\/runs\/(\d+)$/.exec(page.url())?.[1] ?? ''
  const rows = page.getByRole('region', { name: 'Jobs' }).getByRole('row')
  await expect(rows.first()).toBeVisible()
  const before = await rows.count()
  await expect(page.getByText('This page updates by itself.')).toHaveCount(0)

  // Normalize again from the command line, as after a rule change. The worker is running, so the jobs are left to it.
  // The command gets the same throwaway database as the app, has no key, and makes no call.
  const env = { ...process.env, DATABASE_PATH: E2E_DATABASE, DATA_DIR: E2E_DATA_DIR, SERPAPI_KEY: '', ANTHROPIC_API_KEY: '', LOWES_STORE_NUMBER: '1234', LOWES_IMPORT_SOURCE: 'folder' }
  const output = await new Promise<string>((resolve, reject) => {
    execFile(process.execPath, ['--import', 'tsx', 'scripts/renormalize-run.ts', runId], { env, cwd: process.cwd() }, (error, stdout) => (error === null ? resolve(stdout) : reject(error)))
  })
  expect(output).toContain(E2E_DATABASE)

  // One normalize job per retailer is added, and each reaches its end while the page stays open.
  await expect(rows).toHaveCount(before + 2, { timeout: ADDED_JOB_TIMEOUT_MS })
  // A job's state, not the match job's count of pairs "Waiting for review".
  await expect(rows.filter({ hasText: /Waiting(?! for review)|Running/ })).toHaveCount(0, { timeout: ADDED_JOB_TIMEOUT_MS })
  await expect(page.getByText('This page updates by itself.')).toHaveCount(0)
})

test('a run number that does not exist, or is not a number, is answered plainly', async ({ page }) => {
  for (const address of ['/runs/999999', '/runs/abc', '/runs/1%20or%201=1']) {
    await page.goto(address)
    await expect(page.getByRole('alert').filter({ hasText: 'There is no run with that number.' })).toBeVisible()
  }
})
