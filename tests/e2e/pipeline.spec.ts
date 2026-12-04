import { expect, test } from '@playwright/test'
import { confirmRunStart } from './run-start'

const JOB_STEPS = ['Collect', 'Match', 'Compare', 'Recommend'] as const
const RUN_TIMEOUT_MS = 60_000
/** More than two polling intervals. */
const IDLE_WATCH_MS = 5_000

test.describe.configure({ mode: 'serial' })

test('before the first run the stepper shows the plan and that setup is ready', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1, name: 'Pipeline' })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('No run yet for Batteries.')
  await expect(page.getByRole('list', { name: 'Pipeline steps' }).getByRole('heading', { level: 3 })).toHaveText([
    'Categories',
    ...JOB_STEPS,
  ])
  await expect(page.getByRole('listitem', { name: 'Categories: Ready' })).toBeVisible()
  for (const step of JOB_STEPS) {
    await expect(page.getByRole('listitem', { name: `${step}: Not started` })).toBeVisible()
  }
  await expect(page.getByText('No runs yet. Start one above.')).toBeVisible()

  // The line under the steps says what each of the four does, and what is simulated. None is a placeholder any more.
  const note = page.getByText(/^Collect reads/)
  await expect(note).toContainText("Compare sets each of our prices beside the competitor's price for the same product")
  await expect(note).toContainText('Recommend proposes a price under each strategy')
  await expect(note).toContainText('Costs and weekly units are simulated')
  await expect(page.getByText(/placeholder/i)).toHaveCount(0)
})

test('starting a run asks first, and saying no starts nothing', async ({ page }) => {
  await page.goto('/')
  const start = page.getByRole('button', { name: 'Start run' })
  await start.click()
  const dialog = page.getByRole('alertdialog', { name: 'Start a new run for Batteries?' })
  // It says what a run spends before anything is spent.
  await expect(dialog).toContainText('Each search takes up to 25 calls')
  await expect(dialog).toContainText('Calls already made stay spent if you cancel the run.')
  // The safe answer has the focus, so a stray Enter starts nothing.
  await expect(dialog.getByRole('button', { name: 'Not now' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(start).toBeFocused()

  await start.click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('No run yet for Batteries.')
})

test('starting a run drives every step to done without a reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start run' }).click()
  await confirmRunStart(page)
  // The button that opened the dialog is gone once the run starts: the focus goes to the run, beside its Cancel button.
  await expect(page.getByRole('heading', { level: 2, name: 'Batteries', exact: true })).toBeFocused()

  await expect(page.getByRole('status')).toContainText('Run 1: Running')
  await expect(page.getByRole('button', { name: 'Cancel run' })).toBeVisible()
  // The worker picks a job up and reports progress through the polling endpoint. The first run asks for four
  // saved responses, each held back a moment as a live answer is, so a step is in hand when the page next asks.
  await expect(page.getByRole('listitem', { name: /: Running$/ })).toContainText(/of \d jobs?/)
  await expect(page.getByText('The background worker is not running')).toHaveCount(0)

  await expect(page.getByRole('status')).toContainText('Run 1: Succeeded', { timeout: RUN_TIMEOUT_MS })
  for (const step of JOB_STEPS) {
    await expect(page.getByRole('listitem', { name: `${step}: Done` })).toBeVisible()
  }
  await expect(page.getByRole('listitem', { name: 'Collect: Done' })).toContainText('6 of 6 jobs')
  const history = page.getByRole('region', { name: 'Run history' })
  await expect(history.getByRole('row')).toHaveCount(2)
  await expect(history.getByRole('row').nth(1)).toContainText('Succeeded')
  await expect(page.getByRole('button', { name: 'Start new run' })).toBeEnabled()

  // Once the run has ended the page stops asking for status.
  const polls: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/pipeline/status')) polls.push(request.url())
  })
  await page.waitForTimeout(IDLE_WATCH_MS)
  expect(polls).toHaveLength(0)
})

test('a run can be cancelled, and a new one started after it', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Start new run' }).click()
  await confirmRunStart(page)
  await expect(page.getByRole('status')).toContainText('Run 2: Running')

  // At once, without waiting for the page's next look: a later run asks for one saved response only, and
  // the wait for that answer is all the time there is. The cancel lands before a job is in hand or during the first.
  await page.getByRole('button', { name: 'Cancel run' }).click()
  await expect(page.getByRole('status')).toContainText('Run 2: Cancelled', { timeout: RUN_TIMEOUT_MS })
  // The step in hand shows as cancelled, or none does when the cancel landed between two jobs. The run never reached its end:
  // the last step was not started, or was the one in hand when the cancel landed.
  await expect(page.getByRole('listitem', { name: /^Recommend: (Not started|Cancelled)$/ })).toBeVisible()
  expect(await page.getByRole('listitem', { name: /: Cancelled$/ }).count()).toBeLessThanOrEqual(1)
  await expect(page.getByRole('listitem', { name: /: (Running|Waiting)$/ })).toHaveCount(0)
  const history = page.getByRole('region', { name: 'Run history' })
  await expect(history.getByRole('row').nth(1)).toContainText('Cancelled')
  await expect(history.getByRole('row').nth(2)).toContainText('Succeeded')
  await expect(page.getByRole('button', { name: 'Start new run' })).toBeEnabled()
})

test('the status endpoint answers in the standard envelope and validates its input', async ({ request }) => {
  const ok = await request.get('/api/pipeline/status?category=batteries')
  expect(ok.status()).toBe(200)
  expect(ok.headers()['cache-control']).toBe('no-store')
  const body = await ok.json()
  expect(body).toMatchObject({
    success: true,
    data: { category: { slug: 'batteries' }, isActive: false, workerRunning: true, run: { id: 2, status: 'cancelled' } },
  })
  expect(body.data.steps).toHaveLength(4)

  const invalid = await request.get('/api/pipeline/status?category=Not%20Valid')
  expect(invalid.status()).toBe(400)
  expect(await invalid.json()).toEqual({ success: false, error: 'That category is not valid' })

  const unknown = await request.get('/api/pipeline/status?category=no-such')
  expect(unknown.status()).toBe(404)
  expect(await unknown.json()).toEqual({ success: false, error: 'That category does not exist' })
})
