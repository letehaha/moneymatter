import { type APIRequestContext, type Page, expect, test } from '@playwright/test';

import {
  completeOnboarding,
  createAccount,
  createTransaction,
  extractId,
  getTransaction,
  linkTransactions,
  signInViaApi,
} from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import { fakeBankLink } from '../../helpers/bank-seam';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';

const CURRENCY = 'USD';
const creds = buildTestCredentials({ prefix: 'ext-rev' });

let api: APIRequestContext;
let externalAccountId: string;
let systemAccountId: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ playwright }) => {
  await signUpAndVerify({ creds });
  api = await signInViaApi({ playwright, email: creds.email, password: creds.password });
  await completeOnboarding({ request: api, currencyCode: CURRENCY });
  externalAccountId = extractId(
    await createAccount({ request: api, name: 'External Bank Account', currencyCode: CURRENCY, initialBalance: 5000 }),
  );
  systemAccountId = extractId(
    await createAccount({ request: api, name: 'System Wallet', currencyCode: CURRENCY, initialBalance: 5000 }),
  );
});

test.afterAll(async () => {
  await api?.dispose();
});

/**
 * Regression coverage for the "external income → transfer → revert" flow.
 *
 * Pre-fix bug:
 *   When opening a common_transfer where the *external* side is the income, the
 *   manage-transaction dialog was swapping `transaction`/`oppositeTransaction`
 *   so the system expense became the form's primary tx. Side effects:
 *     1. Both Income AND Expense tabs were enabled (system account allows both).
 *     2. Reverting "transfer → income" populated the form with the system
 *        expense's data, so the submit flipped the system expense into an income
 *        instead of just unlinking the original external income.
 */
test.describe('Manage transaction dialog: external transfer revert', () => {
  test.use({
    ignoreHTTPSErrors: true,
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  });

  // The route must be in place before the app first loads, or the cached account flips to bank-linked under an open dialog.
  const openExternalAccount = async ({ page, bankTxId }: { page: Page; bankTxId: string }) => {
    await fakeBankLink({ page, seamAccountId: externalAccountId, bankTxId });
    await loginViaUI({ page, email: creds.email, password: creds.password });
    await page.goto(`/account/${externalAccountId}`);
  };

  const openRecord = async ({ page, amount }: { page: Page; amount: number }) => {
    const txRecord = page
      .locator('[aria-haspopup="true"]')
      .filter({ hasText: String(amount) })
      .first();
    await expect(txRecord).toBeVisible({ timeout: 10_000 });
    await txRecord.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    return dialog;
  };

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  /** Seeds a fresh external income linked as a transfer to a system expense and returns the external income id. */
  async function seedExternalIncomeTransfer({
    amount,
  }: {
    amount: number;
  }): Promise<{ externalIncomeId: string; systemExpenseId: string }> {
    const incomeRes = await createTransaction({
      request: api,
      accountId: externalAccountId,
      amount,
      transactionType: 'income',
    });
    const externalIncomeId = extractId(incomeRes);

    const expenseRes = await createTransaction({
      request: api,
      accountId: systemAccountId,
      amount,
      transactionType: 'expense',
    });
    const systemExpenseId = extractId(expenseRes);

    await linkTransactions({
      request: api,
      ids: [[externalIncomeId, systemExpenseId]],
    });

    return { externalIncomeId, systemExpenseId };
  }

  test('locks the type tabs to the original income type for an external income transfer', async ({ page }) => {
    const amount = 142;
    const { externalIncomeId } = await seedExternalIncomeTransfer({ amount });
    await openExternalAccount({ page, bankTxId: externalIncomeId });

    const dialog = await openRecord({ page, amount });

    // The tx is a common_transfer, so Transfer tab should be selected initially.
    const transferTab = dialog.getByRole('button', { name: /select transfer/i });
    const incomeTab = dialog.getByRole('button', { name: /select income/i });
    const expenseTab = dialog.getByRole('button', { name: /select expense/i });

    await expect(transferTab).toHaveAttribute('aria-pressed', 'true');

    // Wait for form-loading to finish — until then ALL tabs are disabled. Once income
    // becomes enabled we know per-tab disable logic has taken over.
    await expect(incomeTab).toBeEnabled();
    await expect(transferTab).toBeEnabled();

    // Bug-guard: original tx was income on an external account, so expense MUST stay disabled.
    await expect(expenseTab).toBeDisabled();
  });

  test('locks the type tabs to the original expense type for an external expense transfer', async ({ page }) => {
    // Symmetric case — should already work pre-fix, but pinning it down so the
    // normalization change doesn't regress it.
    const amount = 73;

    const expenseRes = await createTransaction({
      request: api,
      accountId: externalAccountId,
      amount,
      transactionType: 'expense',
    });
    const externalExpenseId = extractId(expenseRes);

    const incomeRes = await createTransaction({
      request: api,
      accountId: systemAccountId,
      amount,
      transactionType: 'income',
    });
    const systemIncomeId = extractId(incomeRes);

    await linkTransactions({
      request: api,
      ids: [[externalExpenseId, systemIncomeId]],
    });
    await openExternalAccount({ page, bankTxId: externalExpenseId });

    const dialog = await openRecord({ page, amount });

    const incomeTab = dialog.getByRole('button', { name: /select income/i });
    const expenseTab = dialog.getByRole('button', { name: /select expense/i });

    // Wait for form-loading to finish — until then ALL tabs are disabled.
    await expect(expenseTab).toBeEnabled();
    await expect(incomeTab).toBeDisabled();
  });

  test('reverting transfer → income keeps the external income intact and the system expense as expense', async ({
    page,
  }) => {
    const amount = 211;
    const { externalIncomeId, systemExpenseId } = await seedExternalIncomeTransfer({ amount });
    await openExternalAccount({ page, bankTxId: externalIncomeId });

    const dialog = await openRecord({ page, amount });

    // Wait for form to finish loading (income tab enabled signals tabs are interactive).
    const incomeTab = dialog.getByRole('button', { name: /select income/i });
    await expect(incomeTab).toBeEnabled();

    // Switch back to Income — submit the revert.
    await incomeTab.click();
    await dialog.getByRole('button', { name: /edit transaction/i }).click();

    await expect(page.getByRole('dialog')).not.toBeVisible({ timeout: 10_000 });

    // Verify backend state via API:
    // - external income should be back to a regular not_transfer income, amount preserved
    // - system expense should be unlinked but still expense (NOT income), amount preserved
    const externalBody = await getTransaction({ request: page.request, id: externalIncomeId });
    const externalTx = externalBody.response ?? externalBody;
    expect(externalTx.transactionType).toBe('income');
    expect(externalTx.transferNature).toBe('not_transfer');
    expect(externalTx.transferId).toBeFalsy();
    expect(Number(externalTx.amount)).toBe(amount);

    const systemBody = await getTransaction({ request: page.request, id: systemExpenseId });
    const systemTx = systemBody.response ?? systemBody;
    // The pre-fix bug flipped this to "income" — that's exactly what we're guarding against.
    expect(systemTx.transactionType).toBe('expense');
    expect(systemTx.transferNature).toBe('not_transfer');
    expect(systemTx.transferId).toBeFalsy();
    expect(Number(systemTx.amount)).toBe(amount);
  });
});
