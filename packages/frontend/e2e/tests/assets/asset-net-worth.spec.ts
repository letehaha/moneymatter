import { type Page, expect, test } from '@playwright/test';
import { format, set, subDays } from 'date-fns';

import {
  apiPatch,
  apiPut,
  completeOnboarding,
  createAccount,
  createLoan,
  createPortfolio,
} from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';
import { pickDialogSelect } from '../../helpers/ui';

const CURRENCY = 'USD';
const CHECKING = 'Checking';
const FLAT = 'Flat on Main St';
const MORTGAGE = 'Flat mortgage';
const creds = buildTestCredentials({ prefix: 'asset-nw' });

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
  await expect(page.getByText('Worth', { exact: true })).toBeVisible({ timeout: 15_000 });
}

async function setValue({ page, value, days }: { page: Page; value: number; days: number }) {
  await openFlat({ page });
  await page.getByRole('button', { name: 'Set value' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[data-type="number"]').fill(String(value));
  await dialog.locator('input[type="date"]').fill(dateInput({ days }));
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
}

async function openAddTransaction({ page }: { page: Page }) {
  await page.getByRole('button', { name: /add transaction|new transaction/i }).click();
  return page.getByRole('dialog');
}

async function pickLinkedFlat({ page }: { page: Page }) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Asset or vehicle' }).click();
  await dialog.locator('[data-optional-field="linkedAsset"] button[role="combobox"]').click();
  await page.getByRole('option', { name: FLAT }).click();
}

const linkedCard = ({ page }: { page: Page }) => page.getByTestId('linked-transactions-card');

async function addLinkedTransaction({
  page,
  type,
  value,
  days,
  excludeFromStats,
}: {
  page: Page;
  type: 'income' | 'expense';
  value: number;
  days: number;
  excludeFromStats: boolean;
}) {
  await openFlat({ page });
  const dialog = await openAddTransaction({ page });
  await dialog.getByRole('button', { name: new RegExp(`select ${type}`, 'i') }).click();
  await dialog.locator('input[data-type="number"]').first().fill(String(value));
  await dialog.locator('input[type="datetime-local"]').fill(dateTimeInput({ days }));

  await pickLinkedFlat({ page });

  const excludeSwitch = dialog.locator('[data-optional-field="excludeFromStats"]').getByRole('switch');
  await expect(excludeSwitch).not.toBeChecked();
  if (excludeFromStats) await excludeSwitch.click();

  await dialog.getByRole('button', { name: /create transaction/i }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await expect(linkedCard({ page })).toContainText(value.toLocaleString('en-US'));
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

      const dialog = await openAddTransaction({ page });
      await expect(dialog.locator('button[role="combobox"]').first()).toContainText(CHECKING);
      await expect(dialog.getByRole('button', { name: 'Asset or vehicle' })).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);

      await page.getByRole('button', { name: 'Accounts', exact: true }).first().click();
      await page.getByRole('link', { name: 'All accounts' }).click();
      await page.getByRole('button', { name: 'Create account' }).first().click();
      await page.getByTestId('account-category-asset').click();
      await page.getByPlaceholder('Account name').fill(FLAT);
      await page.getByPlaceholder('Enter the current value').fill('300000');
      await page
        .getByRole('dialog')
        .locator('input[type="date"]')
        .fill(dateInput({ days: 60 }));
      await page.getByRole('button', { name: 'Create', exact: true }).click();

      const overviewCell = ({ label }: { label: string }) =>
        page.locator('main').getByText(label, { exact: true }).locator('xpath=..');
      await expect(overviewCell({ label: 'Real assets' })).toContainText('300,000');
      await expect(overviewCell({ label: 'Total balance' })).toContainText('100,000');
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 0 });
    });

    await test.step('the flat has no transactions tab and no category control', async () => {
      const transactionsTab = page.locator('main').getByRole('tab', { name: 'Transactions', exact: true });
      const categoryRow = ({ category }: { category: string }) =>
        page.locator('main span.capitalize').getByText(category, { exact: true }).locator('xpath=..');

      await page.getByRole('link', { name: CHECKING }).first().click();
      await expect(transactionsTab).toBeVisible();
      await expect(categoryRow({ category: 'General' }).getByRole('button')).toHaveCount(1);

      await openFlat({ page });
      await expect(page.locator('main').getByText('Account category:', { exact: true })).toHaveCount(0);
      await expect(transactionsTab).toHaveCount(0);
    });

    await test.step('the mortgage subtracts from net worth', async () => {
      await createPortfolio({ request: page.request, name: 'Portfolio' });
      await createLoan({ request: page.request, name: MORTGAGE, currencyCode: CURRENCY, balance: 200_000 });
      await page.goto('/dashboard');
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 200_000 });
    });

    await test.step('securing the mortgage by the flat shows its equity and leaves net worth alone', async () => {
      await page.getByRole('link', { name: MORTGAGE }).first().click();
      // The header, Next payment and Loan terms each have an Edit button that opens the same dialog.
      await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
      await pickDialogSelect({ page, nth: 0, optionName: FLAT });
      await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: false }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
      await expect(
        page.locator('main section').filter({ has: page.getByRole('heading', { name: 'Secured by', exact: true }) }),
      ).toContainText(FLAT);

      await openFlat({ page });
      const equity = page.locator('main').getByRole('heading', { name: 'Equity', exact: true }).locator('xpath=../..');
      await expect(equity).toContainText(new RegExp(`Equity${amount({ value: 100_000 })}`));
      await expect(equity).toContainText('33.3% yours');
      await expect(equity).toContainText(new RegExp(`${amount({ value: 200_000 })} owed`));
      await expect(page.getByTestId('linked-loans-card')).toContainText(MORTGAGE);
      await expectNetWorth({ page, cash: 100_000, realAssets: 300_000, loans: 200_000 });
    });

    await test.step('the flat is not offered as an account of a transaction or a transfer', async () => {
      await openFlat({ page });
      const dialog = await openAddTransaction({ page });
      const expectFlatNotOffered = async ({
        nth,
        offered,
        hidden = [FLAT],
      }: {
        nth: number;
        offered: string;
        hidden?: string[];
      }) => {
        await dialog.locator('button[role="combobox"]').nth(nth).click();
        await expect(page.getByRole('option', { name: offered })).toBeVisible();
        for (const name of hidden) await expect(page.getByRole('option', { name })).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('option')).toHaveCount(0);
      };
      await expectFlatNotOffered({ nth: 0, offered: CHECKING });
      await expect(dialog.getByRole('button', { name: 'Asset or vehicle' })).toBeVisible();

      const plannedToggle = dialog.getByRole('switch', { name: 'Planned' });
      await plannedToggle.click();
      await expect(plannedToggle).toBeChecked();
      await expectFlatNotOffered({ nth: 0, offered: CHECKING });
      await plannedToggle.click();
      await expect(plannedToggle).not.toBeChecked();

      await dialog.getByRole('button', { name: /select income/i }).click();
      await expect(dialog.getByRole('button', { name: 'Asset or vehicle' })).toBeVisible();
      await expectFlatNotOffered({ nth: 0, offered: CHECKING });

      await dialog.getByRole('button', { name: /select transfer/i }).click();
      await expect(dialog.getByRole('button', { name: 'Asset or vehicle' })).toHaveCount(0);
      await expectFlatNotOffered({ nth: 0, offered: CHECKING });
      await expectFlatNotOffered({ nth: 1, offered: 'Out of wallet', hidden: [FLAT, MORTGAGE] });

      await expect(dialog.locator('button[data-value="loan"]')).toHaveCount(0);
      await dialog.locator('button[data-value="portfolio"]').click();
      await expectFlatNotOffered({ nth: 0, offered: CHECKING });
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('a down payment linked to the flat only lowers cash', async () => {
      await addLinkedTransaction({ page, type: 'expense', value: 15_000, days: 30, excludeFromStats: true });
      await expectNetWorth({ page, cash: 85_000, realAssets: 300_000, loans: 200_000 });
    });

    await test.step('a loan payment only moves cash into the debt', async () => {
      await page.getByRole('link', { name: MORTGAGE }).first().click();
      await page.getByRole('button', { name: 'Record payment' }).first().click();
      await pickDialogSelect({ page, nth: 0, optionName: CHECKING });
      const dialog = page.getByRole('dialog');
      await dialog.getByPlaceholder('0.00').fill('5000');
      await dialog.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
      await expectNetWorth({ page, cash: 80_000, realAssets: 300_000, loans: 195_000 });
    });

    await test.step('a new value moves net worth by the change in value', async () => {
      await setValue({ page, value: 330_000, days: 20 });
      await expectNetWorth({ page, cash: 80_000, realAssets: 330_000, loans: 195_000 });
    });

    await test.step('rent linked to the flat only raises cash', async () => {
      await addLinkedTransaction({ page, type: 'income', value: 2_000, days: 10, excludeFromStats: false });
      await expectNetWorth({ page, cash: 82_000, realAssets: 330_000, loans: 195_000 });
    });

    await test.step('deleting the value brings back the previous one', async () => {
      await openFlat({ page });
      await page
        .locator('main')
        .getByRole('tab', { name: /^Value history/ })
        .click();
      await page
        .getByRole('tabpanel')
        .getByRole('listitem')
        .filter({ hasText: '330,000' })
        .getByRole('button', { name: 'Delete value' })
        .click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByText('Value deleted')).toBeVisible();
      await page.locator('main').getByRole('tab', { name: 'Money in and out', exact: true }).click();
      await expectNetWorth({ page, cash: 82_000, realAssets: 300_000, loans: 195_000 });
    });

    await test.step('selling the flat leaves cash and debt only', async () => {
      await addLinkedTransaction({ page, type: 'income', value: 310_000, days: 3, excludeFromStats: true });
      await setValue({ page, value: 0, days: 3 });
      await expectNetWorth({ page, cash: 392_000, realAssets: 0, loans: 195_000 });
    });

    await test.step('Create more starts the next entry without the link', async () => {
      await openFlat({ page });
      const dialog = await openAddTransaction({ page });
      const amountInput = dialog.locator('input[data-type="number"]').first();
      await dialog.getByRole('switch', { name: 'Create more' }).click();
      await amountInput.fill('4321');
      await pickLinkedFlat({ page });
      await dialog.getByRole('button', { name: /create transaction/i }).click();

      await expect(amountInput).toHaveValue('');
      await expect(dialog.getByRole('button', { name: 'Asset or vehicle' })).toBeVisible();
      await expect(dialog.locator('[data-optional-field="linkedAsset"]')).toHaveCount(0);
      await dialog.getByRole('button', { name: 'Close' }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(linkedCard({ page })).toContainText('4,321');
    });

    await test.step('clearing the link takes the transaction off the flat', async () => {
      await linkedCard({ page }).getByText('4,321').click();
      const dialog = page.getByRole('dialog');
      await dialog
        .locator('[data-optional-field="linkedAsset"]')
        .getByRole('button', { name: 'Clear selection' })
        .click();
      await dialog.getByRole('button', { name: /edit transaction/i }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
      await expect(linkedCard({ page })).not.toContainText('4,321');
      await expect(linkedCard({ page })).toContainText('310,000');
      await expectNetWorth({ page, cash: 387_679, realAssets: 0, loans: 195_000 });
    });

    await test.step('an archived flat can still be linked', async () => {
      await openFlat({ page });
      const flatUrl = page.url();
      const flatId = new URL(flatUrl).pathname.split('/').pop();
      await apiPut({ request: page.request, path: `/api/v1/accounts/${flatId}`, data: { status: 'archived' } });
      await page.goto('/dashboard');

      const dialog = await openAddTransaction({ page });
      await dialog.locator('input[data-type="number"]').first().fill('1234');
      await pickLinkedFlat({ page });
      await dialog.getByRole('button', { name: /create transaction/i }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

      await page.goto(flatUrl);
      await expect(linkedCard({ page })).toContainText('1,234');
    });
  });
});
