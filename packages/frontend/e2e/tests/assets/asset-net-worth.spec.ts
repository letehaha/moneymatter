import { type Page, expect, test } from '@playwright/test';
import { format, set, subDays } from 'date-fns';

import { apiPatch, completeOnboarding, createAccount, createLoan } from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';
import { pickDialogSelect } from '../../helpers/ui';

const CURRENCY = 'USD';
const CHECKING = 'Checking';
const FLAT = 'Flat on Main St';
const MORTGAGE = 'Flat mortgage';
const creds = buildTestCredentials({ prefix: 'asset-nw' });

// Noon, and days apart: a value absorbs every transfer on its own UTC day.
const daysAgo = ({ days }: { days: number }) =>
  set(subDays(new Date(), days), { hours: 12, minutes: 0, seconds: 0, milliseconds: 0 });
const dateInput = ({ days }: { days: number }) => format(daysAgo({ days }), 'yyyy-MM-dd');
const dateTimeInput = ({ days }: { days: number }) => format(daysAgo({ days }), "yyyy-MM-dd'T'HH:mm");

const amount = ({ value }: { value: number }) => `[^\\d]*${value.toLocaleString('en-US')}(\\.00)?(?!\\d|,)`;

interface Worth {
  cash: number;
  realAssets: number;
  loans: number;
}

// Steps must move between pages through the sidebar: a reload would empty the query cache and hide stale totals.
async function expectNetWorth({ page, cash, realAssets, loans }: { page: Page } & Worth) {
  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  const widget = page.locator('[data-widget-id="assets-liabilities"]');

  await expect(widget).toContainText(new RegExp(`Net worth${amount({ value: cash + realAssets - loans })}`), {
    timeout: 15_000,
  });
  for (const [label, value] of [
    ['Cash', cash],
    ['Real assets', realAssets],
    ['Loans', loans],
  ] as const) {
    if (value === 0) await expect(widget).not.toContainText(label);
    else await expect(widget).toContainText(new RegExp(`${label}\\s*<?\\d+%${amount({ value })}`));
  }
}

async function openFlat({ page }: { page: Page }) {
  await page.getByRole('link', { name: FLAT }).first().click();
  await expect(page.getByText('Current value', { exact: true })).toBeVisible({ timeout: 15_000 });
}

async function setValue({ page, value, days }: { page: Page; value: number; days: number }) {
  await openFlat({ page });
  await page.getByRole('button', { name: 'Set value' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="number"]').fill(String(value));
  await dialog.locator('input[type="date"]').fill(dateInput({ days }));
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
}

async function submitTransfer({ page, value, days }: { page: Page; value: number; days: number }) {
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[type="number"]').first().fill(String(value));
  await dialog.locator('input[type="datetime-local"]').fill(dateTimeInput({ days }));
  await dialog.getByRole('button', { name: /create transaction/i }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
}

async function transferIn({ page, value, days }: { page: Page; value: number; days: number }) {
  await openFlat({ page });
  await page.getByRole('button', { name: /add transaction|new transaction/i }).click();
  await expect(page.getByRole('dialog').locator('button[role="combobox"]').nth(1)).toContainText(FLAT);
  await pickDialogSelect({ page, nth: 0, optionName: CHECKING });
  await submitTransfer({ page, value, days });
}

async function transferOut({ page, value, days }: { page: Page; value: number; days: number }) {
  await page.getByRole('link', { name: 'Dashboard' }).first().click();
  await page.getByRole('button', { name: /add transaction|new transaction/i }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /select transfer/i }).click();
  await pickDialogSelect({ page, nth: 0, optionName: FLAT });
  await dialog.locator('button[role="combobox"]').nth(1).click();
  await expect(page.getByRole('option', { name: CHECKING })).toBeVisible();
  await expect(page.getByRole('option', { name: MORTGAGE })).toHaveCount(0);
  await page.getByRole('option', { name: CHECKING }).click();
  await submitTransfer({ page, value, days });
}

test.describe('Asset, mortgage and net worth', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeEach(async ({ page }) => {
    await signUpAndVerify({ creds });
    await loginViaUI({ page, email: creds.email, password: creds.password });
    await completeOnboarding({ request: page.request, currencyCode: CURRENCY });
    await createAccount({ request: page.request, name: CHECKING, currencyCode: CURRENCY, initialBalance: 100_000 });
    await apiPatch({
      request: page.request,
      path: '/api/v1/user/settings',
      data: { dashboard: { widgets: [{ widgetId: 'assets-liabilities', colSpan: 2, rowSpan: 2 }] } },
    });
  });

  test('net worth follows a mortgaged flat from purchase to sale', async ({ page }) => {
    test.setTimeout(240_000);

    await test.step('creating the flat adds its value to net worth, outside the total balance', async () => {
      await page.goto('/dashboard');
      await expectNetWorth({ page, cash: 100_000, realAssets: 0, loans: 0 });

      await page.getByRole('button', { name: 'Accounts', exact: true }).first().click();
      await page.getByRole('link', { name: 'All accounts' }).click();
      await page.getByRole('button', { name: 'Create account' }).first().click();
      await page.getByPlaceholder('Account name').fill(FLAT);
      await page.getByTestId('account-category-field').click();
      await page.getByTestId('account-category-asset').click();
      await page.getByPlaceholder('Enter the current value').fill('300000');
      await page
        .getByRole('dialog')
        .locator('input[type="date"]')
        .fill(dateInput({ days: 60 }));
      await page.getByRole('button', { name: 'Create', exact: true }).click();

      const overviewCell = ({ label }: { label: string }) =>
        page.locator('main').getByText(label, { exact: true }).locator('xpath=..');
      await expect(overviewCell({ label: 'Total balance' })).toContainText('100,000');
      await expect(overviewCell({ label: 'Real assets' })).toContainText('300,000');
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 0 });
    });

    await test.step('the mortgage subtracts from net worth', async () => {
      await createLoan({ request: page.request, name: MORTGAGE, currencyCode: CURRENCY, balance: 200_000 });
      await page.goto('/dashboard');
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 200_000 });
    });

    await test.step('securing the mortgage by the flat shows its equity and leaves net worth alone', async () => {
      await page.getByRole('link', { name: MORTGAGE }).first().click();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await pickDialogSelect({ page, nth: 0, optionName: FLAT });
      await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: false }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
      await expect(page.locator('main').getByText('Secured by', { exact: true }).locator('xpath=..')).toContainText(
        FLAT,
      );

      await openFlat({ page });
      const card = page.getByTestId('linked-loans-card');
      await expect(card).toContainText(new RegExp(`Equity${amount({ value: 100_000 })}`));
      await expect(card).toContainText(/Loan to value\s*66\.7%/);
      await expect(card).toContainText(MORTGAGE);
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 200_000 });
    });

    await test.step('a transfer in only moves cash into the flat', async () => {
      await transferIn({ page, value: 15_000, days: 30 });
      await expectNetWorth({ page, cash: 85_000, realAssets: 315_000, loans: 200_000 });
    });

    await test.step('a loan payment only moves cash into the debt', async () => {
      await page.getByRole('link', { name: MORTGAGE }).first().click();
      await page.getByRole('button', { name: 'Record payment' }).first().click();
      await pickDialogSelect({ page, nth: 0, optionName: CHECKING });
      const dialog = page.getByRole('dialog');
      await dialog.locator('input[type="number"]').fill('5000');
      await dialog.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
      await expectNetWorth({ page, cash: 80_000, realAssets: 315_000, loans: 195_000 });
    });

    await test.step('a new value moves net worth by the change in value', async () => {
      await setValue({ page, value: 330_000, days: 20 });
      await expectNetWorth({ page, cash: 80_000, realAssets: 330_000, loans: 195_000 });
    });

    await test.step('a transfer dated before the value is absorbed by it', async () => {
      await transferIn({ page, value: 2_000, days: 40 });
      await expectNetWorth({ page, cash: 78_000, realAssets: 330_000, loans: 195_000 });
    });

    await test.step('a transfer out after the value lowers the flat and raises cash', async () => {
      await transferOut({ page, value: 10_000, days: 10 });
      await expectNetWorth({ page, cash: 88_000, realAssets: 320_000, loans: 195_000 });
    });

    await test.step('deleting the value re-derives the flat from what remains', async () => {
      await openFlat({ page });
      await page
        .locator('div:has(> div > h3:text-is("Value history"))')
        .getByRole('listitem')
        .filter({ hasText: '330,000' })
        .getByRole('button')
        .click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText('Value deleted')).toBeVisible();
      await expectNetWorth({ page, cash: 88_000, realAssets: 307_000, loans: 195_000 });
    });

    await test.step('selling the flat leaves cash and debt only', async () => {
      await transferOut({ page, value: 310_000, days: 3 });
      await setValue({ page, value: 0, days: 3 });
      await expectNetWorth({ page, cash: 398_000, realAssets: 0, loans: 195_000 });
    });
  });
});
