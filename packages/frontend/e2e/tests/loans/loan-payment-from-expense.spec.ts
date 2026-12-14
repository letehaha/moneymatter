import { type APIRequestContext, type Locator, type Page, expect, test } from '@playwright/test';
import { format, subDays } from 'date-fns';

import {
  apiDelete,
  apiGet,
  apiPatch,
  completeOnboarding,
  createAccount,
  createCategory,
  createLoan,
  createTransaction,
  extractId,
  getTransaction,
  signInViaApi,
} from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import {
  type ApiTransaction,
  fakeBankLink,
  listAccountTransactions,
  openTransactionDialog,
} from '../../helpers/bank-seam';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';
import { fieldCombobox } from '../../helpers/ui';

const CURRENCY = 'USD';
const CHECKING = 'Checking';
const SAVINGS = 'Savings';
const BANK_CARD = 'Bank card';
const CATEGORY = 'Housing costs';
const CREATE_LOAN = 'Car loan';
const EDIT_LOAN = 'Mortgage';
const BANK_LOAN = 'Student loan';
const OUTSTANDING = 120_000;
// 6% APR (the createLoan default) on 120,000 is 600 of interest a month; the rest of a payment is principal.
const PLANNED_PAYMENT = 1000;
const ANCHOR_DAYS_AGO = 40;
const EDIT_AMOUNT = 777;
const BANK_AMOUNT = 655;

const creds = buildTestCredentials({ prefix: 'loan-expense' });

let api: APIRequestContext;
let checkingId: string;
let categoryId: string;
let createLoanId: string;
let editLoanId: string;
let bankLoanId: string;
let bankCardId: string;
let bankExpenseId: string;

type ApiTx = ApiTransaction & {
  transactionType: string;
  transferNature: string;
  transferId: string | null;
  categoryId: string | null;
};

const loanBalance = async ({ loanId }: { loanId: string }) => {
  const body = await apiGet({ request: api, path: `/api/v1/loans/${loanId}` });
  return Number((body.response ?? body).currentBalance);
};

const txById = async ({ id }: { id: string }) => {
  const body = await getTransaction({ request: api, id });
  return (body.response ?? body) as ApiTx;
};

const createAnchoredLoan = async ({ name }: { name: string }) => {
  const loanId = extractId(
    await createLoan({
      request: api,
      name,
      currencyCode: CURRENCY,
      balance: OUTSTANDING,
      plannedPayment: PLANNED_PAYMENT,
    }),
  );
  await apiPatch({
    request: api,
    path: `/api/v1/loans/${loanId}`,
    data: {
      currentBalance: OUTSTANDING,
      currentBalanceAsOf: format(subDays(new Date(), ANCHOR_DAYS_AGO), 'yyyy-MM-dd'),
    },
  });
  return loanId;
};

const txDialog = ({ page }: { page: Page }) =>
  page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { name: /(create|edit) transaction/i }) })
    .first();

const loanPaymentPill = ({ dialog }: { dialog: Locator }) =>
  dialog.getByRole('button', { name: 'Loan payment', exact: true });

const loanPaymentCard = ({ dialog }: { dialog: Locator }) => dialog.locator('[data-test="loan-payment-card"]');

const openAddTransaction = async ({ page }: { page: Page }) => {
  await page.goto('/dashboard');
  await page.getByRole('button', { name: 'Add transaction' }).click();
  const dialog = txDialog({ page });
  await expect(dialog).toBeVisible();
  return dialog;
};

const openLoanPaymentDialog = async ({ page, dialog, loan }: { page: Page; dialog: Locator; loan: string }) => {
  await loanPaymentPill({ dialog }).click();
  const loanDialog = page.getByRole('dialog', { name: 'Loan payment', exact: true });
  await expect(loanDialog).toBeVisible();
  await loanDialog.locator('button[role="combobox"]').first().click();
  await page.getByRole('option', { name: loan }).click();
  await expect(loanDialog.locator('button[role="combobox"]').first()).toContainText(loan);
  return loanDialog;
};

const applyPrincipal = async ({ loanDialog, principal }: { loanDialog: Locator; principal: number }) => {
  await loanDialog.getByPlaceholder('Enter the part that lowers the loan').fill(String(principal));
  await loanDialog.getByRole('button', { name: 'Apply', exact: true }).click();
  await expect(loanDialog).toHaveCount(0);
};

test.describe.configure({ mode: 'serial' });

test.describe('Loan payment from the expense form', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeAll(async ({ playwright }) => {
    await signUpAndVerify({ creds });
    api = await signInViaApi({ playwright, email: creds.email, password: creds.password });
    await completeOnboarding({ request: api, currencyCode: CURRENCY });

    checkingId = extractId(
      await createAccount({ request: api, name: CHECKING, currencyCode: CURRENCY, initialBalance: 100_000 }),
    );
    await createAccount({ request: api, name: SAVINGS, currencyCode: CURRENCY, initialBalance: 5_000 });
    categoryId = extractId(await createCategory({ request: api, name: CATEGORY, color: '#8f5b34' }));

    createLoanId = await createAnchoredLoan({ name: CREATE_LOAN });
    editLoanId = await createAnchoredLoan({ name: EDIT_LOAN });
    bankLoanId = await createAnchoredLoan({ name: BANK_LOAN });
    bankCardId = extractId(
      await createAccount({ request: api, name: BANK_CARD, currencyCode: CURRENCY, initialBalance: 10_000 }),
    );
    bankExpenseId = extractId(
      await createTransaction({ request: api, accountId: bankCardId, amount: BANK_AMOUNT, categoryId }),
    );
  });

  test.afterAll(async () => {
    await apiDelete({ request: api, path: '/api/v1/user/delete' }).catch(() => undefined);
    await api.dispose();
  });

  test.beforeEach(async ({ page }) => {
    // Registered before the app first loads, so the cached Bank card never flips to bank-linked under an open dialog.
    await fakeBankLink({ page, seamAccountId: bankCardId, bankTxId: bankExpenseId });
    await loginViaUI({ page, email: creds.email, password: creds.password });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('create: the pill prefills an editable principal estimate and Save stores the loan payment', async ({
    page,
  }) => {
    const dialog = await openAddTransaction({ page });
    await dialog.getByRole('button', { name: /select expense/i }).click();

    await fieldCombobox({ scope: dialog, label: 'Account' }).click();
    await page.getByRole('option', { name: CHECKING }).click();
    const amount = dialog.locator('input[data-type="number"]').first();
    await amount.fill('1000');
    await amount.blur();
    await dialog.getByRole('button', { name: 'Select category' }).click();
    await page.getByLabel('Search category').fill(CATEGORY);
    await page.getByRole('option', { name: CATEGORY }).click();

    const loanDialog = await openLoanPaymentDialog({ page, dialog, loan: CREATE_LOAN });
    await expect(loanDialog.getByText('From this expense', { exact: true })).toBeVisible();
    await expect(loanDialog.locator('[data-test="loan-payment-expense-summary"]')).toContainText(CHECKING);
    const principal = loanDialog.getByPlaceholder('Enter the part that lowers the loan');
    const interest = loanDialog.getByPlaceholder('Interest part of the payment');
    await expect(principal).toHaveValue('400');
    await expect(interest).toHaveValue('600');
    await expect(loanDialog.getByText('Estimate', { exact: true })).toBeVisible();
    await expect(
      loanDialog.locator('label').filter({ hasText: 'Count principal as spending' }).getByRole('checkbox'),
    ).toBeChecked();

    await principal.fill('450');
    await expect(interest).toHaveValue('550');
    await loanDialog.getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(loanDialog).toHaveCount(0);

    await expect(loanPaymentCard({ dialog })).toContainText(CREATE_LOAN);
    await expect(loanPaymentPill({ dialog })).toHaveCount(0);

    await dialog.getByRole('button', { name: 'Create transaction' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

    await expect.poll(() => loanBalance({ loanId: createLoanId })).toBe(-(OUTSTANDING - 450));
    const cashLegs = (await listAccountTransactions({ api, accountId: checkingId })) as ApiTx[];
    const expense = cashLegs.find((tx) => Number(tx.amount) === 1000);
    expect(expense).toMatchObject({
      transactionType: 'expense',
      transferNature: 'transfer_to_loan',
      categoryId,
    });
    const loanLegs = await listAccountTransactions({ api, accountId: createLoanId });
    expect(loanLegs.map((leg) => Number(leg.amount))).toEqual([450]);
  });

  test('edit from the list: add a loan payment, reopen it as an expense, remove it to restore a plain expense', async ({
    page,
  }) => {
    const expenseId = extractId(
      await createTransaction({ request: api, accountId: checkingId, amount: EDIT_AMOUNT, categoryId }),
    );

    await page.goto(`/account/${checkingId}`);
    let { dialog, submitButton } = await openTransactionDialog({ page, rowText: String(EDIT_AMOUNT) });
    const loanDialog = await openLoanPaymentDialog({ page, dialog, loan: EDIT_LOAN });
    await applyPrincipal({ loanDialog, principal: 300 });
    await expect(loanPaymentCard({ dialog })).toContainText(EDIT_LOAN);
    await submitButton.click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    await expect.poll(() => loanBalance({ loanId: editLoanId })).toBe(-(OUTSTANDING - 300));
    expect(await txById({ id: expenseId })).toMatchObject({ transferNature: 'transfer_to_loan', categoryId });

    await page.goto(`/account/${checkingId}`);
    ({ dialog, submitButton } = await openTransactionDialog({ page, rowText: String(EDIT_AMOUNT) }));
    await expect(dialog.getByRole('button', { name: /select expense/i })).toHaveAttribute('aria-pressed', 'true');
    const card = loanPaymentCard({ dialog });
    await expect(card).toContainText(EDIT_LOAN);

    await card.getByRole('button', { name: 'Remove loan payment' }).click();
    await expect(card).toHaveCount(0);
    await expect(dialog.locator('[data-test="loan-payment-removed"]')).toContainText(
      'Removed. Saving makes this a plain expense again.',
    );
    await submitButton.click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

    await expect.poll(() => loanBalance({ loanId: editLoanId })).toBe(-OUTSTANDING);
    expect(await txById({ id: expenseId })).toMatchObject({
      transactionType: 'expense',
      transferNature: 'not_transfer',
      transferId: null,
      categoryId,
    });
    expect(await listAccountTransactions({ api, accountId: editLoanId })).toHaveLength(0);
  });

  test('pill rules: Expense only, not planned, and loans are no Transfer destination', async ({ page }) => {
    const dialog = await openAddTransaction({ page });
    await dialog.getByRole('button', { name: /select expense/i }).click();
    await expect(loanPaymentPill({ dialog })).toBeVisible();

    const plannedToggle = dialog.getByRole('switch', { name: 'Planned' });
    await plannedToggle.click();
    await expect(plannedToggle).toBeChecked();
    await expect(loanPaymentPill({ dialog })).toHaveCount(0);
    await plannedToggle.click();
    await expect(loanPaymentPill({ dialog })).toBeVisible();

    await dialog.getByRole('button', { name: /select income/i }).click();
    await expect(loanPaymentPill({ dialog })).toHaveCount(0);

    await dialog.getByRole('button', { name: /select transfer/i }).click();
    await expect(dialog.locator('button[data-value="portfolio"]')).toBeVisible();
    await expect(dialog.locator('button[data-value="loan"]')).toHaveCount(0);
    await expect(loanPaymentPill({ dialog })).toHaveCount(0);

    await fieldCombobox({ scope: dialog, label: 'From account' }).click();
    await page.getByRole('option', { name: CHECKING }).click();
    await fieldCombobox({ scope: dialog, label: 'To account' }).click();
    await expect(page.getByRole('option', { name: SAVINGS })).toBeVisible();
    for (const loan of [CREATE_LOAN, EDIT_LOAN, BANK_LOAN]) {
      await expect(page.getByRole('option', { name: loan })).toHaveCount(0);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByRole('option')).toHaveCount(0);
  });

  test('bank-synced expense becomes a loan payment', async ({ page }) => {
    await page.goto(`/account/${bankCardId}`);
    const { dialog, submitButton, amountInput } = await openTransactionDialog({ page, rowText: String(BANK_AMOUNT) });
    await expect(amountInput).toBeDisabled();
    const loanDialog = await openLoanPaymentDialog({ page, dialog, loan: BANK_LOAN });
    await applyPrincipal({ loanDialog, principal: 200 });
    await expect(loanPaymentCard({ dialog })).toContainText(BANK_LOAN);
    await submitButton.click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

    await expect.poll(() => loanBalance({ loanId: bankLoanId })).toBe(-(OUTSTANDING - 200));
    expect(await txById({ id: bankExpenseId })).toMatchObject({
      transactionType: 'expense',
      transferNature: 'transfer_to_loan',
      categoryId,
    });
    expect(Number((await txById({ id: bankExpenseId })).amount)).toBe(BANK_AMOUNT);
  });
});
