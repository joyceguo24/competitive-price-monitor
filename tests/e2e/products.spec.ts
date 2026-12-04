import { expect, type Page, test } from '@playwright/test'
import { confirmRunStart } from './run-start'

const RUN_TIMEOUT_MS = 60_000
const ENERGIZER = 'MAX AA Batteries (36-Pack), Double A Alkaline Batteries'

test.describe.configure({ mode: 'serial' })

const filters = (page: Page) => page.getByRole('form', { name: 'Filter products' })
const productRows = (page: Page) => page.getByRole('table').first().getByRole('row').filter({ has: page.getByRole('rowheader') })

/** The page is filled by a pipeline run. Start one if no earlier test has. */
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage()
  await page.goto('/products')
  const empty = page.getByRole('heading', { name: 'No products yet' })
  await expect(empty.or(filters(page))).toBeVisible()
  if (await empty.isVisible()) {
    await page.goto('/')
    await page.getByRole('button', { name: /^Start (new )?run$/ }).click()
    await confirmRunStart(page)
    await expect(page.getByRole('status')).toContainText('Succeeded', { timeout: RUN_TIMEOUT_MS })
  }
  await page.close()
})

test('lists the collected products with their latest price and stock', async ({ page }) => {
  await page.goto('/products')
  await expect(page.getByRole('status')).toHaveText('3 of 3 products')
  await expect(productRows(page)).toHaveCount(3)
  const energizer = page.getByRole('row', { name: new RegExp(ENERGIZER.replace(/[()]/g, '\\$&')) })
  await expect(energizer).toContainText('The Home Depot')
  await expect(energizer).toContainText('Energizer')
  await expect(energizer).toContainText('$15.87')
  await expect(energizer).toContainText('was $21.87 (Special-Buy)')
  await expect(energizer).toContainText('In stock')
})

test('filters by brand, retailer and price status, and keeps the filters in the address', async ({ page }) => {
  await page.goto('/products')
  await filters(page).getByLabel('Brand').selectOption('Duracell')
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/brand=Duracell/)
  await expect(page.getByRole('status')).toHaveText('1 of 3 products')
  await expect(productRows(page)).toHaveCount(1)
  await expect(filters(page).getByLabel('Brand')).toHaveValue('Duracell')

  await filters(page).getByLabel('Price status').selectOption({ label: 'Price hidden' })
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('status')).toHaveText('0 of 3 products')
  await expect(page.getByText('No product matches these filters.')).toBeVisible()

  await filters(page).getByRole('link', { name: 'Clear' }).click()
  await expect(page.getByRole('status')).toHaveText('3 of 3 products')
  // The fields follow the address: after Clear they show no filter, not the ones chosen before.
  await expect(filters(page).getByLabel('Brand')).toHaveValue('')
  await expect(filters(page).getByLabel('Price status')).toHaveValue('')

  await filters(page).getByLabel('Retailer').selectOption({ label: "Lowe's" })
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('status')).toHaveText('0 of 3 products')
})

test('opens a product to show its barcode, attributes and price history, and closes it again', async ({ page }) => {
  await page.goto('/products?brand=Energizer')
  await page.getByRole('link', { name: ENERGIZER }).click()
  await expect(page).toHaveURL(/brand=Energizer&product=\d+/)
  const detail = page.getByRole('region', { name: ENERGIZER })
  await expect(detail).toContainText('00039800068194')
  await expect(detail).toContainText('E91SBP36H')
  await expect(detail).toContainText('Battery Size')
  const history = detail.getByRole('table', { name: 'Price observations, newest first' })
  await expect(history.getByRole('row')).toHaveCount(3)
  await expect(history).toContainText('Product call')
  await expect(history).toContainText('Search result')
  const outbound = detail.getByRole('link', { name: "Open on the retailer's site" })
  await expect(outbound).toHaveAttribute('href', /^https:\/\/www\.homedepot\.com\/p\//)
  await expect(outbound).toHaveAttribute('rel', 'noopener noreferrer')

  await detail.getByRole('link', { name: 'Close' }).click()
  await expect(detail).toHaveCount(0)
  await expect(page).toHaveURL(/\/products\?brand=Energizer$/)
})

test('Escape closes an open product and gives the focus back to its link', async ({ page }) => {
  await page.goto('/products?brand=Energizer')
  const link = page.getByRole('link', { name: ENERGIZER })
  await link.click()
  const detail = page.getByRole('region', { name: ENERGIZER })
  await expect(detail).toBeFocused()
  await expect(page.getByRole('row', { name: new RegExp(ENERGIZER.replace(/[()]/g, '\\$&')) })).toHaveAttribute('aria-current', 'true')
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
  await expect(page).toHaveURL(/\/products\?brand=Energizer$/)
  await expect(link).toBeFocused()
})

test('Escape in the search box belongs to the box, not to the open product', async ({ page }) => {
  await page.goto('/products?brand=Energizer')
  await page.getByRole('link', { name: ENERGIZER }).click()
  const detail = page.getByRole('region', { name: ENERGIZER })
  await expect(detail).toBeFocused()
  await filters(page).getByLabel('Search').fill('max')
  await filters(page).getByLabel('Search').press('Escape')
  await expect(detail).toBeVisible()
  await detail.focus()
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)
})

test.describe('on a screen too narrow to show a product beside the list', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('the open product is a sheet over the list: the keyboard stays in it, and a click beside it closes it', async ({ page }) => {
    await page.goto('/products?brand=Energizer')
    await page.getByRole('link', { name: ENERGIZER }).click()
    const detail = page.getByRole('region', { name: ENERGIZER })
    await expect(detail).toBeFocused()
    // Backwards from the sheet the focus leaves the page rather than landing on a row hidden under the sheet.
    await page.keyboard.press('Shift+Tab')
    expect(await page.evaluate(() => document.activeElement?.closest('table, form') ?? null)).toBeNull()
    await page.mouse.click(40, 400)
    await expect(detail).toHaveCount(0)
    await expect(page).toHaveURL(/\/products\?brand=Energizer$/)
  })
})

test('finds a product by a word of its title or its model', async ({ page }) => {
  await page.goto('/products')
  await filters(page).getByLabel('Search').fill('e91sbp36h')
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/q=e91sbp36h/)
  await expect(page.getByRole('status')).toHaveText('1 of 3 products')
  await expect(productRows(page)).toHaveCount(1)
  await expect(productRows(page).first()).toContainText(ENERGIZER)
  // Every word must be found, each in any field: the brand is not in this title, but in its own field.
  await filters(page).getByLabel('Search').fill('energizer  max')
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  // The count reads the same as for the search before, so wait for the address: typing before the page
  // arrives would be put back to what the address says once it does.
  await expect(page).toHaveURL(/q=energizer\+\+max/)
  await expect(page.getByRole('status')).toHaveText('1 of 3 products')
  await expect(productRows(page).first()).toContainText(ENERGIZER)
  await filters(page).getByLabel('Search').fill('no such battery')
  await filters(page).getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByText('No product matches these filters.')).toBeVisible()
})

test('shows what normalizing read from a product, and where each value came from', async ({ page }) => {
  await page.goto('/products?brand=Energizer')
  await expect(page.getByRole('row', { name: new RegExp(ENERGIZER.replace(/[()]/g, '\\$&')) })).toContainText('AA × 36')
  await page.getByRole('link', { name: ENERGIZER }).click()
  const attributes = page.getByRole('region', { name: ENERGIZER }).getByRole('table', { name: 'Normalized attributes' })
  await expect(attributes.getByRole('row', { name: /^Size/ })).toContainText('AA')
  await expect(attributes.getByRole('row', { name: /^Size/ })).toContainText('Specification table')
  await expect(attributes.getByRole('row', { name: /^Chemistry/ })).toContainText('Alkaline')
  await expect(attributes.getByRole('row', { name: /^Cells per pack/ })).toContainText('36')
  await expect(attributes.getByRole('row', { name: /^Product line/ })).toContainText('max')
  await expect(page.getByRole('region', { name: ENERGIZER })).toContainText('Compared with the other retailer.')
})

test('lists compared products by default and the others under the scope filter', async ({ page }) => {
  await page.goto('/products')
  await expect(filters(page).getByLabel('Products to list')).toHaveValue('in')
  await filters(page).getByLabel('Products to list').selectOption({ label: 'Not compared' })
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page).toHaveURL(/scope=out/)
  await expect(page.getByRole('status')).toHaveText('0 of 3 products')
  await expect(page.getByText('No product matches these filters.')).toBeVisible()
  await filters(page).getByLabel('Products to list').selectOption({ label: 'All products' })
  await page.getByRole('button', { name: 'Apply filters' }).click()
  await expect(page.getByRole('status')).toHaveText('3 of 3 products')
})

test('ignores values in the address that do not validate', async ({ page }) => {
  await page.goto('/products?retailer=abc&status=on_sale&product=-4&brand=')
  await expect(page.getByRole('status')).toHaveText('3 of 3 products')
  await expect(page.getByRole('region')).toHaveCount(0)
})
