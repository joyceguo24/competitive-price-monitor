import { expect, test } from '@playwright/test'

test('the home page shows the seeded reference data read from the database', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { level: 1, name: 'Pricing Intelligence' })).toBeVisible()

  const homeDepot = page.getByRole('row', { name: /The Home Depot/ })
  await expect(homeDepot).toContainText('Competitor')
  await expect(homeDepot).toContainText('Data API')
  await expect(homeDepot).toContainText('6891')

  const lowes = page.getByRole('row', { name: /Lowe's/ })
  await expect(lowes).toContainText('Us')
  await expect(lowes).toContainText('Hand-entered file')
  await expect(lowes).toContainText('Not set')

  const categories = page.getByRole('region', { name: 'Categories' }).getByRole('listitem')
  await expect(categories).toHaveText(['Batteries', 'AA', 'AAA', 'C', 'D', '9V', 'Coin and button', 'Specialty'])

  const strategies = page.getByRole('region', { name: 'Pricing strategies' }).getByRole('listitem')
  await expect(strategies).toHaveCount(2)
  await expect(strategies.first()).toContainText('Match: 15% margin floor, at most 15% change per run')

  // Next.js adds its own role=alert route announcer, so check our message by its text.
  await expect(page.getByText('The database is not set up')).toHaveCount(0)
})
