import { type APIRequestContext, type Locator, type Page, expect, test } from '@playwright/test';
import { format, subDays } from 'date-fns';

import {
  addUserCurrencies,
  apiDelete,
  apiGet,
  apiPatch,
  completeOnboarding,
  createAccount,
  createLoan,
  createTransaction,
  extractId,
  signInViaApi,
} from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import { type ApiTransaction, listAccountTransactions, utcDaysAgo } from '../../helpers/bank-seam';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';

const CURRENCY = 'USD';
const CHECKING = 'Checking';
const EURO_ACCOUNT = 'Euro wallet';
const RECORD_LOAN = 'Car loan';
const LINK_LOAN = 'Mortgage';
const SPENDING_LOAN = 'Personal loan';
const COUNT_PRINCIPAL = 'Count principal as spending';
const INTEREST_PLACEHOLDER = 'Interest part of the payment';
const OUTSTANDING = 120_000;
// 6% APR (the createLoan default) on 120,000 is 600 of interest a month; the rest of a payment is principal.
const PLANNED_PAYMENT = 1000;
const ANCHOR_DAYS_AGO = 40;

const creds = buildTestCredentials({ prefix: 'loan-principal' });

const POST_ANCHOR = [
  { amount: 1010, days: 30 },
  { amount: 1020, days: 25 },
  { amount: 1030, days: 20 },
  { amount: 1040, days: 15 },
] as const;
const PRE_ANCHOR = { amount: 1050, days: 50 };
const CROSS_CURRENCY = { amount: 1060, days: 45 };

const usd = ({ value }: { value: number }) =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

let api: APIRequestContext;
let checkingId: string;
let recordLoanId: string;
let linkLoanId: string;

const loanBalance = async ({ loanId }: { loanId: string }) => {
  const body = await apiGet({ request: api, path: `/api/v1/loans/${loanId}` });
  return Number((body.response ?? body).currentBalance);
};

const loanLegs = ({ loanId }: { loanId: string }) => listAccountTransactions({ api, accountId: loanId });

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

type CashLeg = ApiTransaction & { transferId: string | null; countPrincipalAsSpending: boolean };

const paymentSpendingFlags = async ({ loanId }: { loanId: string }) => {
  const transferIds = new Set(((await loanLegs({ loanId })) as CashLeg[]).map((leg) => leg.transferId));
  const cashLegs = (await listAccountTransactions({ api, accountId: checkingId })) as CashLeg[];
  return cashLegs
    .filter((tx) => tx.transferId !== null && transferIds.has(tx.transferId))
    .map((tx) => ({ amount: Number(tx.amount), countPrincipalAsSpending: tx.countPrincipalAsSpending }))
    .sort((a, b) => a.amount - b.amount);
};

const countPrincipalCheckbox = ({ scope }: { scope: Locator }) =>
  scope.locator('label').filter({ hasText: COUNT_PRINCIPAL }).getByRole('checkbox');

const openLoan = async ({ page, loanId }: { page: Page; loanId: string }) => {
  await page.goto(`/loans/${loanId}`);
  await expect(page.getByText('Principal left to pay', { exact: true })).toBeVisible({ timeout: 15_000 });
};

const openLinkDialog = async ({ page }: { page: Page }) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Link previous payments' }).click();
  const dialog = page.getByRole('dialog', { name: 'Link previous payments' });
  await expect(dialog).toBeVisible();
  await expect(linkRow({ dialog, amount: POST_ANCHOR[0].amount })).toBeVisible({ timeout: 15_000 });
  return dialog;
};

const linkRow = ({ dialog, amount }: { dialog: Locator; amount: number }) =>
  dialog.locator('[data-index]').filter({ hasText: amount.toLocaleString('en-US') });

const principalInput = ({ row }: { row: Locator }) => row.locator('input[data-type="number"]');

test.describe.configure({ mode: 'serial' });

test.describe('Loan payments: principal-only part lowers the balance', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test.beforeAll(async ({ playwright }) => {
    await signUpAndVerify({ creds });
    api = await signInViaApi({ playwright, email: creds.email, password: creds.password });
    await completeOnboarding({ request: api, currencyCode: CURRENCY });
    await addUserCurrencies({ request: api, currencyCode: 'EUR' });

    checkingId = extractId(
      await createAccount({ request: api, name: CHECKING, currencyCode: CURRENCY, initialBalance: 100_000 }),
    );
    const euroId = extractId(
      await createAccount({ request: api, name: EURO_ACCOUNT, currencyCode: 'EUR', initialBalance: 10_000 }),
    );

    recordLoanId = await createAnchoredLoan({ name: RECORD_LOAN });
    linkLoanId = await createAnchoredLoan({ name: LINK_LOAN });

    for (const { amount, days } of [...POST_ANCHOR, PRE_ANCHOR]) {
      await createTransaction({
        request: api,
        accountId: checkingId,
        amount,
        time: utcDaysAgo({ days, hour: 12 }).toISOString(),
      });
    }
    await createTransaction({
      request: api,
      accountId: euroId,
      amount: CROSS_CURRENCY.amount,
      time: utcDaysAgo({ days: CROSS_CURRENCY.days, hour: 12 }).toISOString(),
    });
  });

  test.afterAll(async () => {
    await apiDelete({ request: api, path: '/api/v1/user/delete' }).catch(() => undefined);
    await api.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await loginViaUI({ page, email: creds.email, password: creds.password });
  });

  test('record payment: principal is prefilled from the plan, capped by the amount, and only it lowers the balance', async ({
    page,
  }) => {
    await openLoan({ page, loanId: recordLoanId });
    await expect(page.getByText(usd({ value: OUTSTANDING }), { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Record payment' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Record payment', { exact: true })).toBeVisible();

    await dialog.locator('button[role="combobox"]').first().click();
    await page.getByRole('option', { name: new RegExp(CHECKING) }).click();

    const amount = dialog.getByPlaceholder('0.00');
    const principal = dialog.getByPlaceholder('Enter the part that lowers the loan');
    await amount.fill('1000');
    await amount.blur();
    const interest = dialog.getByPlaceholder(INTEREST_PLACEHOLDER);
    await expect(principal).toHaveValue('400');
    await expect(interest).toHaveValue('600');
    await expect(dialog.getByText('Estimate', { exact: true })).toBeVisible();

    await principal.fill('1200');
    await principal.blur();
    await expect(dialog.getByText("Principal can't be more than the amount")).toBeVisible();
    await dialog.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(dialog).toBeVisible();
    expect(await loanBalance({ loanId: recordLoanId })).toBe(-OUTSTANDING);

    await principal.fill('450');
    await expect(dialog.getByText("Principal can't be more than the amount")).toHaveCount(0);
    await expect(interest).toHaveValue('550');
    await dialog.getByRole('button', { name: 'Record', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

    await expect(page.getByText(usd({ value: OUTSTANDING - 450 }), { exact: true })).toBeVisible();
    expect(await loanBalance({ loanId: recordLoanId })).toBe(-(OUTSTANDING - 450));
    const legs = await loanLegs({ loanId: recordLoanId });
    expect(legs.map((leg) => Number(leg.amount))).toEqual([450]);
    expect(
      legs.map((leg) => Number((leg as ApiTransaction & { interestAmount: number | null }).interestAmount)),
    ).toEqual([550]);
  });

  test('edit payment: the stored principal shows and survives a save and a note edit', async ({ page }) => {
    const [loanLeg] = await loanLegs({ loanId: recordLoanId });
    expect(loanLeg, 'payment recorded by the previous test').toBeTruthy();
    const sourceLeg = (await listAccountTransactions({ api, accountId: checkingId })).find(
      (tx) => tx.id !== loanLeg!.id && Number(tx.amount) === 1000,
    );
    expect(sourceLeg).toBeTruthy();

    await openLoan({ page, loanId: recordLoanId });
    await page.locator('[aria-haspopup="true"]').filter({ hasText: '450' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Edit loan payment', { exact: true })).toBeVisible();
    await expect(dialog.getByPlaceholder('0.00')).toHaveValue('1000');
    await expect(dialog.getByPlaceholder('Enter the part that lowers the loan')).toHaveValue('450');
    await expect(dialog.getByPlaceholder(INTEREST_PLACEHOLDER)).toHaveValue('550');
    await expect(dialog.getByText('Estimate', { exact: true })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    expect(await loanBalance({ loanId: recordLoanId })).toBe(-(OUTSTANDING - 450));

    // The loan payment dialog has no note; the source leg's note is edited inline in the transactions table.
    const note = 'March mortgage';
    await page.goto('/transactions');
    await page.locator(`[data-inline-cell="${sourceLeg!.id}:note"]`).click();
    const editor = page.getByRole('dialog', { name: 'Note' });
    await editor.locator('input').fill(note);
    await editor.getByRole('button', { name: /^Save/ }).click();
    await expect(editor).toHaveCount(0);

    await expect
      .poll(
        async () =>
          (await listAccountTransactions({ api, accountId: checkingId })).find((tx) => tx.id === sourceLeg!.id)?.note,
      )
      .toBe(note);
    const legs = await loanLegs({ loanId: recordLoanId });
    expect(legs.map((leg) => Number(leg.amount))).toEqual([450]);
    expect(await loanBalance({ loanId: recordLoanId })).toBe(-(OUTSTANDING - 450));
  });

  test('link dialog layout: checked rows grow without overlapping, shift-click picks a range', async ({ page }) => {
    await openLoan({ page, loanId: linkLoanId });
    const dialog = await openLinkDialog({ page });

    const newest = linkRow({ dialog, amount: POST_ANCHOR[3].amount });
    const third = linkRow({ dialog, amount: POST_ANCHOR[1].amount });
    await newest.getByRole('checkbox').click();
    await third.getByRole('checkbox').click({ modifiers: ['Shift'] });

    const picked = POST_ANCHOR.slice(1).map(({ amount }) => linkRow({ dialog, amount }));
    for (const row of picked) {
      await expect(row.getByRole('checkbox')).toBeChecked();
      await expect(principalInput({ row })).toBeVisible();
      await expect(row.getByRole('button', { name: /^Estimate:/ })).toBeVisible();
    }
    await expect(dialog.getByText('3 selected')).toBeVisible();
    await expect(linkRow({ dialog, amount: POST_ANCHOR[0].amount }).getByRole('checkbox')).not.toBeChecked();

    await expect
      .poll(async () => {
        const boxes = (await Promise.all((await dialog.locator('[data-index]').all()).map((row) => row.boundingBox())))
          .filter((box) => box !== null)
          .sort((a, b) => a.y - b.y);
        return boxes.every((box, i) => i === 0 || boxes[i - 1]!.y + boxes[i - 1]!.height <= box.y + 0.5);
      })
      .toBe(true);

    for (const row of picked) {
      const rowBox = (await row.boundingBox())!;
      const inputBox = (await principalInput({ row }).boundingBox())!;
      const estimateBox = (await row.getByRole('button', { name: /^Estimate:/ }).boundingBox())!;
      expect(inputBox.y + inputBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 0.5);
      expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 0.5);
      expect(estimateBox.y + estimateBox.height).toBeLessThanOrEqual(inputBox.y + 0.5);
      expect(Math.abs(estimateBox.x + estimateBox.width - (inputBox.x + inputBox.width))).toBeLessThanOrEqual(2);
    }
  });

  test('link dialog: principals are required after the balance date, estimates fill them, only principals lower the balance', async ({
    page,
  }) => {
    await openLoan({ page, loanId: linkLoanId });
    const dialog = await openLinkDialog({ page });
    const submit = dialog.getByRole('button', { name: /^(Fill \d+ principals?|Link \d+)/ });

    const oldest = linkRow({ dialog, amount: POST_ANCHOR[0].amount });
    const second = linkRow({ dialog, amount: POST_ANCHOR[1].amount });
    await oldest.getByRole('checkbox').click();
    await second.getByRole('checkbox').click();
    await expect(principalInput({ row: oldest })).toBeVisible();
    await expect(principalInput({ row: second })).toBeVisible();
    await expect(submit).toHaveText('Fill 2 principals or apply estimates');
    await expect(submit).toBeDisabled();

    await oldest.getByRole('button', { name: `Estimate: ${usd({ value: 410 })}` }).click();
    await expect(principalInput({ row: oldest })).toHaveValue('410');
    await expect(submit).toHaveText('Fill 1 principal or apply estimates');
    await expect(submit).toBeDisabled();

    const crossCurrency = linkRow({ dialog, amount: CROSS_CURRENCY.amount });
    await crossCurrency.getByRole('checkbox').click();
    await expect(crossCurrency.getByRole('checkbox')).toBeChecked();
    await expect(principalInput({ row: crossCurrency })).toHaveCount(0);
    await crossCurrency.getByRole('checkbox').click();

    const preAnchor = linkRow({ dialog, amount: PRE_ANCHOR.amount });
    await preAnchor.getByRole('checkbox').click();
    await expect(principalInput({ row: preAnchor })).toBeVisible();

    await dialog.getByRole('button', { name: 'Apply estimate to all' }).click();
    await expect(principalInput({ row: preAnchor })).toHaveValue('');
    await expect(submit).toHaveText('Link 3');
    await expect(submit).toBeEnabled();
    const principals = await Promise.all(
      [oldest, second].map(async (row) => Number(await principalInput({ row }).inputValue())),
    );
    // The second row's outstanding is 120,000 less the first row's 410, so its interest is 597.95.
    expect(principals).toEqual([410, 422.05]);

    await submit.click();
    await expect(page.getByText('Linked 3 payments to the loan.')).toBeVisible({ timeout: 15_000 });

    const principalSum = principals[0]! + principals[1]!;
    await expect.poll(() => loanBalance({ loanId: linkLoanId })).toBeCloseTo(-(OUTSTANDING - principalSum), 2);
    const legAmounts = (await loanLegs({ loanId: linkLoanId })).map((leg) => Number(leg.amount)).sort((a, b) => a - b);
    expect(legAmounts).toEqual([...principals, PRE_ANCHOR.amount].sort((a, b) => a - b));
    await expect(page.getByText(usd({ value: OUTSTANDING - principalSum }), { exact: true })).toBeVisible();
  });

  test('count principal as spending: per-payment choice, hidden across currencies, loan setting applies to existing payments', async ({
    page,
  }) => {
    const loanId = await createAnchoredLoan({ name: SPENDING_LOAN });

    const recordPayment = async ({ amount, countPrincipal }: { amount: number; countPrincipal: boolean }) => {
      await page.getByRole('button', { name: 'Record payment' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByText('Record payment', { exact: true })).toBeVisible();
      const accountSelect = dialog.locator('button[role="combobox"]').first();

      await accountSelect.click();
      await page.getByRole('option', { name: new RegExp(EURO_ACCOUNT) }).click();
      await expect(dialog.getByPlaceholder('Enter the part that lowers the loan')).toHaveCount(0);
      await expect(countPrincipalCheckbox({ scope: dialog })).toHaveCount(0);

      await accountSelect.click();
      await page.getByRole('option', { name: new RegExp(CHECKING) }).click();
      const checkbox = countPrincipalCheckbox({ scope: dialog });
      await expect(checkbox).toBeVisible();
      await expect(checkbox).toBeChecked();

      const amountInput = dialog.getByPlaceholder('0.00');
      await amountInput.fill(String(amount));
      await amountInput.blur();
      if (!countPrincipal) {
        await checkbox.click();
        await expect(checkbox).not.toBeChecked();
      }
      await dialog.getByRole('button', { name: 'Record', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    };

    await openLoan({ page, loanId });
    await recordPayment({ amount: 800, countPrincipal: false });
    await recordPayment({ amount: 900, countPrincipal: true });
    await expect
      .poll(() => paymentSpendingFlags({ loanId }))
      .toEqual([
        { amount: 800, countPrincipalAsSpending: false },
        { amount: 900, countPrincipalAsSpending: true },
      ]);

    await openLoan({ page, loanId });
    await page.getByRole('button', { name: 'Edit', exact: true }).first().click();
    const editDialog = page.getByRole('dialog', { name: 'Edit loan' });
    const wholePayment = editDialog.getByRole('radio', { name: /^Count the whole payment/ });
    const interestOnly = editDialog.getByRole('radio', { name: /^Count only the interest/ });
    await expect(wholePayment).toBeChecked();
    await interestOnly.click();
    await expect(interestOnly).toBeChecked();
    await editDialog.getByRole('button', { name: 'Save changes' }).click();

    const prompt = page.getByRole('alertdialog');
    await expect(prompt.getByText('Apply to existing payments?')).toBeVisible();
    await expect(
      prompt.getByText('This loan has 2 payments in its currency. Apply the new setting to them too?'),
    ).toBeVisible();
    await expect(prompt.getByRole('button', { name: 'Only new payments' })).toBeVisible();
    await prompt.getByRole('button', { name: 'Apply to 2 payments' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('alertdialog')).toHaveCount(0);

    await expect
      .poll(() => paymentSpendingFlags({ loanId }))
      .toEqual([
        { amount: 800, countPrincipalAsSpending: false },
        { amount: 900, countPrincipalAsSpending: false },
      ]);
    const loan = await apiGet({ request: api, path: `/api/v1/loans/${loanId}` });
    expect((loan.response ?? loan).loanDetails.countPrincipalAsSpending).toBe(false);
  });
});
