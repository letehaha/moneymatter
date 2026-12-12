import { expect, test } from '@playwright/test';

import { apiPost, completeOnboarding, createAccount, extractId } from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';

const creds = buildTestCredentials({ prefix: 'budget-forecast' });

test.use({ viewport: { width: 1280, height: 900 } });

test.beforeAll(async () => {
  await signUpAndVerify({ creds });
});

test('shows the budget summary and lets pooled budgets opt into expected recurring income', async ({ page }) => {
  await loginViaUI({ page, email: creds.email, password: creds.password });
  await completeOnboarding({ request: page.request, currencyCode: 'USD' });
  const account = await createAccount({
    request: page.request,
    name: 'Budget account',
    currencyCode: 'USD',
    initialBalance: 1000,
  });
  await apiPost({
    request: page.request,
    path: `/api/v1/accounts/${extractId(account)}/balance-adjustment`,
    data: { targetBalance: 1125 },
  });
  await page.goto('/budget');
  await page.getByRole('button', { name: 'Start budgeting' }).click();

  const setup = page.getByRole('dialog');
  await setup.getByRole('switch', { name: 'Smart pre-fill' }).setChecked(false);
  await setup.getByRole('switch', { name: 'Fund from a pool' }).setChecked(true);
  await setup.getByRole('button', { name: 'Create budget' }).click();
  await page.waitForURL(/\/budget\/[^/]+$/);

  const totals = page.getByRole('heading', { name: 'Budget status', exact: true });
  const upcoming = page.getByRole('heading', { name: 'Upcoming payments', exact: true });
  await expect(totals.locator('..')).toContainText(/Assigned.*Spent.*Available.*Overspent.*0 lines/);
  await expect(upcoming.locator('..')).toContainText(/Inflows.*Outflows/);
  await expect(page.getByRole('heading', { name: 'Ready to assign', exact: true })).toBeVisible();
  await expect(page.getByText('Net cash flow', { exact: true }).locator('..').locator('dd')).toHaveText('$125.00');

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(upcoming).toBeVisible();
  await expect(totals).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });

  await page.getByRole('button', { name: 'Budget settings' }).first().click();
  const settings = page.getByRole('dialog');
  const forecast = settings.getByRole('switch', { name: 'Include expected recurring income' });
  await expect(forecast).not.toBeChecked();
  await expect(forecast).toHaveAccessibleDescription(
    /Transaction type to Income.*link an account included in this budget/,
  );
  await forecast.click();
  await expect(forecast).toBeChecked();
  await settings.getByRole('link', { name: 'Recurring payments', exact: true }).click();
  await expect(page).toHaveURL(/\/planned\/recurring-payments$/);
});
