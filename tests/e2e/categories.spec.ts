import { expect, test } from '@playwright/test'

test('categories lists both retailers and the battery tree', async ({ page }) => {
  await page.goto('/categories')
  const retailers = page.getByRole('region', { name: 'Retailers' })
  const homeDepot = retailers.getByRole('row', { name: /The Home Depot/ })
  await expect(homeDepot).toContainText('Competitor')
  await expect(homeDepot).toContainText('Data API')
  await expect(homeDepot).toContainText('6891')
  const lowes = retailers.getByRole('row', { name: /Lowe's/ })
  await expect(lowes).toContainText('Hand-entered file')
  await expect(lowes).toContainText('Not set')

  const tree = page.getByRole('region', { name: 'Category tree' })
  await expect(tree.getByRole('rowheader')).toHaveText([
    'Batteries',
    'AA',
    'AAA',
    'C',
    'D',
    '9V',
    'Coin and button',
    'Specialty',
  ])
})

test('a category can be switched off and on, and the change is stored', async ({ page }) => {
  await page.goto('/categories')
  const toggle = page.getByRole('switch', { name: 'AAA active' })
  await expect(toggle).toBeChecked()

  await toggle.click()
  await expect(toggle).not.toBeChecked()
  await page.reload()
  await expect(page.getByRole('switch', { name: 'AAA active' })).not.toBeChecked()

  await page.getByRole('switch', { name: 'AAA active' }).click()
  await expect(page.getByRole('switch', { name: 'AAA active' })).toBeChecked()
})

test('a priority change is stored and reorders the tree', async ({ page }) => {
  await page.goto('/categories')
  const tree = page.getByRole('region', { name: 'Category tree' })
  const specialty = page.getByRole('spinbutton', { name: 'Specialty priority' })
  await expect(specialty).toHaveValue('7')

  await specialty.fill('0')
  await tree.getByRole('row', { name: /Specialty/ }).getByRole('button', { name: 'Save' }).click()
  await expect(tree.getByRole('rowheader').nth(1)).toHaveText('Specialty')
  await page.reload()
  await expect(page.getByRole('spinbutton', { name: 'Specialty priority' })).toHaveValue('0')

  await page.getByRole('spinbutton', { name: 'Specialty priority' }).fill('7')
  await tree.getByRole('row', { name: /Specialty/ }).getByRole('button', { name: 'Save' }).click()
  await expect(tree.getByRole('rowheader').last()).toHaveText('Specialty')
})

test('switching the top category off blocks a run until it is switched back on', async ({ page }) => {
  await page.goto('/categories')
  await page.getByRole('switch', { name: 'Batteries active' }).click()
  await expect(page.getByRole('switch', { name: 'Batteries active' })).not.toBeChecked()

  await page.goto('/')
  await expect(page.getByRole('listitem', { name: 'Categories: Needs attention' })).toContainText(
    'Batteries is switched off',
  )
  await expect(page.getByRole('button', { name: /Start (new )?run/ })).toBeDisabled()

  await page.goto('/categories')
  await page.getByRole('switch', { name: 'Batteries active' }).click()
  await expect(page.getByRole('switch', { name: 'Batteries active' })).toBeChecked()
  await page.goto('/')
  await expect(page.getByRole('button', { name: /Start (new )?run/ })).toBeEnabled()
})
