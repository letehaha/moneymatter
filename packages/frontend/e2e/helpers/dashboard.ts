import { type Locator, type Page, expect } from '@playwright/test';

/** Resolves once the next dashboard settings write lands; create it before the action that saves. */
export const waitForSettingsSave = ({ page }: { page: Page }) =>
  page
    .waitForResponse(
      (response) => response.url().includes('/api/v1/user/settings') && response.request().method() !== 'GET',
    )
    .then((response) => expect(response.ok()).toBe(true));

/** Adds widgets through Customize → Add widgets; the dialog's Save persists the layout. */
export async function addDashboardWidgets({ page, widgetIds }: { page: Page; widgetIds: string[] }) {
  await page.getByRole('button', { name: 'Customize', exact: true }).click();
  await page.getByRole('button', { name: 'Add widgets' }).click();
  for (const widgetId of widgetIds) await page.getByTestId(`add-widget-${widgetId}`).click();
  const saved = waitForSettingsSave({ page });
  await page.getByTestId('add-widgets-save').click();
  await saved;
}

export async function boxOf({ locator }: { locator: Locator }) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('Element not measurable');
  return box;
}
