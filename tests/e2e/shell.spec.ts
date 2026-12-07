import { expect, test } from '@playwright/test'

/**
 * The frame around every page: the skip link, the breadcrumbs and the menu on
 * a narrow screen. It writes nothing, and runs after the specs that start runs.
 */

test('a skip link leads past the menu to the page itself', async ({ page }) => {
  await page.goto('/settings')
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Skip to main content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  // The skip leaves no entry in the history, so one Back after the next page returns to this one.
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Products' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Products' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
})

test('a page under another names the way back to it', async ({ page }) => {
  await page.goto('/runs/1')
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Pipeline' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible()

  await page.goto('/matches/golden')
  await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Matches' }).click()
  await expect(page).toHaveURL(/\/matches$/)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the menu opens, leads to a page, and is gone once the page is there', async ({ page }) => {
    await page.goto('/')
    // The sidebar does not fit, so the pages are behind the menu button.
    await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Open the menu' }).click()
    const menu = page.getByRole('dialog', { name: 'Menu' })
    await expect(menu.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page')
    await menu.getByRole('link', { name: 'Compare', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Compare' })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)

    await page.getByRole('button', { name: 'Open the menu' }).click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Open the menu' })).toBeFocused()
  })
})
