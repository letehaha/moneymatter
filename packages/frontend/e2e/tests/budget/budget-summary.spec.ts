import { expect, test } from '@playwright/test';
import { format } from 'date-fns';

import {
  apiPost,
  completeOnboarding,
  createAccount,
  createCategory,
  createSubscription,
  createTransaction,
  extractId,
} from '../../helpers/api-client';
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
  await expect(totals.locator('..')).toContainText(/Assigned.*Spent.*Available.*Overspent.*0 lines/);
  await expect(page.getByRole('heading', { name: 'Ready to assign', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Projected closing balance' })).toHaveCount(0);

  const headerActions = page.getByRole('link', { name: 'How budgeting works' }).locator('..');
  const controls = headerActions.locator('a, button');
  for (const [index, name] of ['How budgeting works', 'Options', 'Budget settings', 'Summary'].entries()) {
    await expect(controls.nth(index)).toHaveAccessibleName(name);
  }
  await headerActions.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Manage layout' })).toBeVisible();
  await page.keyboard.press('Escape');
  const sidebar = headerActions.getByRole('button', { name: 'Summary' });
  const panelWasOpen = await sidebar.getAttribute('aria-pressed');
  await sidebar.click();
  await expect(sidebar).toHaveAttribute('aria-pressed', panelWasOpen === 'true' ? 'false' : 'true');
  await sidebar.click();

  const openPanel = async () => {
    if ((await sidebar.getAttribute('aria-pressed')) !== 'true') await sidebar.click();
    await expect(sidebar).toHaveAttribute('aria-pressed', 'true');
  };
  const scheduled = page.getByRole('button', { name: /^Scheduled/ }).locator('..');
  const cashForecast = page.getByRole('button', { name: /^Cash forecast/ }).locator('..');
  await openPanel();
  await expect(scheduled).toContainText(/Received.*Incoming.*Paid.*Outgoing/);
  await expect(cashForecast).toContainText('Projected closing balance');
  await expect(cashForecast.getByText('Net cash flow', { exact: true }).locator('..').locator('dd')).toHaveText(
    '$125.00',
  );

  const planId = new URL(page.url()).pathname.split('/').at(-1)!;
  const groceries = extractId(
    await createCategory({ request: page.request, name: 'Market groceries', color: '#222222' }),
  );
  await apiPost({
    request: page.request,
    path: `/api/v1/budget-plans/${planId}/lines`,
    data: { name: 'Groceries', categoryIds: [groceries] },
  });
  const checkout = await createTransaction({
    request: page.request,
    accountId: extractId(account),
    categoryId: groceries,
    amount: 30,
    note: 'Market checkout',
  });
  const dueDate = format(new Date(), 'yyyy-MM-dd');
  const schedule = {
    frequency: 'monthly',
    dueDate,
    startDate: dueDate,
    accountId: extractId(account),
    expectedCurrencyCode: 'USD',
  } as const;
  const bill = await createSubscription({
    request: page.request,
    payload: { ...schedule, name: 'Market membership', expectedAmount: 30 },
  });
  await apiPost({
    request: page.request,
    path: `/api/v1/subscriptions/${extractId(bill)}/transactions`,
    data: { transactionIds: [extractId(checkout)] },
  });
  await createSubscription({
    request: page.request,
    payload: { ...schedule, name: 'Expected salary', expectedAmount: 50, transactionType: 'income' },
  });
  await page.reload();
  await openPanel();
  await totals
    .locator('..')
    .getByRole('button', { name: /^Spent/ })
    .click();
  const spent = page.getByRole('dialog', { name: 'Transactions included in Spent' });
  await expect(spent.getByText('Market checkout')).toBeVisible();
  await expect(spent.getByText('Budget activity')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(spent).toBeHidden();

  for (const [name, text] of [
    ['Received', 'No matching transactions in this period.'],
    ['Incoming', 'Expected salary'],
    ['Paid', 'Market checkout'],
    ['Outgoing', 'No matching transactions in this period.'],
  ]) {
    await scheduled.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    const payment = page.getByRole('dialog', { name, exact: true });
    await expect(payment.getByText(text, { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(payment).toBeHidden();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Options', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'How budgeting works' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Period overview', exact: true }).click();
  await expect(cashForecast).toContainText('Projected closing balance');
  await expect(scheduled).toContainText(/Received.*Incoming.*Paid.*Outgoing/);
  await page.keyboard.press('Escape');
  await expect(scheduled).toBeHidden();
  await expect(totals).toBeVisible();
  await totals
    .locator('..')
    .getByRole('button', { name: /^Overspent/ })
    .click();
  const overspent = page.getByRole('dialog', { name: 'Transactions on overspent lines' });
  await expect(overspent.getByText('Market checkout')).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press('Escape');
  await expect(overspent).toBeHidden();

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
