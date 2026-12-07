import { expect, test } from '@playwright/test'

const PLACEHOLDER_PAGES = [
  { link: 'Products', path: '/products', empty: 'No products yet', step: 'Collect' },
  { link: 'Matches', path: '/matches', empty: 'No matches yet', step: 'Match' },
  { link: 'Compare', path: '/compare', empty: 'No comparisons yet', step: 'Compare' },
  { link: 'Recommendations', path: '/recommendations', empty: 'No recommendations yet', step: 'Recommend' },
] as const

test('the sidebar reaches all seven pages and marks the current one', async ({ page }) => {
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link')).toHaveText([
    'Pipeline',
    'Categories',
    'Products',
    'Matches',
    'Compare',
    'Recommendations',
    'Settings',
  ])
  await expect(nav.getByRole('link', { name: 'Pipeline' })).toHaveAttribute('aria-current', 'page')

  for (const target of PLACEHOLDER_PAGES) {
    await nav.getByRole('link', { name: target.link, exact: true }).click()
    await expect(page).toHaveURL(target.path)
    await expect(page.getByRole('heading', { level: 1, name: target.link })).toBeVisible()
    await expect(nav.getByRole('link', { name: target.link, exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(nav.getByRole('link', { name: 'Pipeline' })).not.toHaveAttribute('aria-current', 'page')
    // A real empty state: what is missing and which pipeline step fills it.
    await expect(page.getByRole('heading', { level: 2, name: target.empty })).toBeVisible()
    await expect(page.getByText(`Filled by the ${target.step} step.`)).toBeVisible()
  }
})

test('settings shows the seeded strategies and thresholds', async ({ page }) => {
  await page.goto('/settings')
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible()
  const strategies = page.getByRole('region', { name: 'Pricing strategies' }).getByRole('listitem')
  await expect(strategies).toHaveCount(2)
  await expect(strategies.first()).toContainText('Match: 15% margin floor, at most 15% change per run')
  // Which comparisons may move a price is a setting of the strategy, and the page says it.
  await expect(strategies.first()).toContainText('Acts on: same item. A competitor price in doubt holds ours.')
  await expect(page.getByRole('region', { name: 'Thresholds' })).toContainText('10 days')
  await expect(page.getByText('The database is not set up')).toHaveCount(0)
})

test("a run's activity endpoint validates the run number and answers plainly", async ({ request }) => {
  const invalid = await request.get('/api/runs/abc/activity')
  expect(invalid.status()).toBe(400)
  expect(await invalid.json()).toEqual({ success: false, error: 'That run number is not valid' })
  const missing = await request.get('/api/runs/999999/activity')
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toEqual({ success: false, error: 'That run does not exist' })
  const foreign = await request.get('/api/runs/1/activity', { headers: { host: 'evil.example:3210' }, maxRedirects: 0 })
  expect(foreign.status()).toBe(403)
})

test('a request that arrives under another host name is refused', async ({ request }) => {
  for (const path of ['/', '/categories', '/api/pipeline/status']) {
    const foreign = await request.get(path, { headers: { host: 'evil.example:3210' }, maxRedirects: 0 })
    expect(foreign.status(), path).toBe(403)
    expect(await foreign.text()).not.toContain('Batteries')
  }
  const forwarded = await request.get('/api/pipeline/status', { headers: { 'x-forwarded-host': 'evil.example' } })
  expect(forwarded.status()).toBe(403)
  const local = await request.get('/api/pipeline/status')
  expect(local.status()).toBe(200)
})
