import type { Page } from '@playwright/test'

/**
 * Starting a run asks for a confirmation first, since a real run spends paid
 * data API calls. Call this right after pressing "Start run" or "Start new run".
 */
export async function confirmRunStart(page: Page): Promise<void> {
  await page.getByRole('alertdialog').getByRole('button', { name: 'Start the run' }).click()
}
