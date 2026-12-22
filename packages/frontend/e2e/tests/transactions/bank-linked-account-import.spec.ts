import { type APIRequestContext, expect, test } from '@playwright/test';

import {
  completeOnboarding,
  createAccount,
  createTransaction,
  extractId,
  signInViaApi,
} from '../../helpers/api-client';
import { loginViaUI } from '../../helpers/auth';
import {
  BALANCE_TOGGLE_LABEL,
  BANK_TIME,
  POST_LINK_TIME,
  SEAM_AT,
  SYNCED_LEGS_HINT,
  SYNCED_LOCK,
  assignSingleCategory,
  assignSingleCurrency,
  fakeBankLink,
  importCsvIntoAccount,
  listAccountTransactions,
  openSingleAccountOptions,
  openTransactionDialog,
  readBalance,
  toCsvDate,
  toDateTimeInput,
  uploadCsv,
  utcDaysAgo,
} from '../../helpers/bank-seam';
import { buildTestCredentials, signUpAndVerify } from '../../helpers/test-setup';

const CURRENCY = 'USD';
const creds = buildTestCredentials({ prefix: 'bank-seam-import' });

const SEAM_ACCOUNT = 'Seam Import Account';
const NO_LINK_DAY_ACCOUNT = 'No Link Day Bank';
const BANK_NOTE = 'Bank card payment';
const POST_LINK_NOTE = 'Post-link coffee';
const EDIT_NOTE = 'Imported groceries';
const DIALOG_DELETE_NOTE = 'Imported pharmacy';
const BULK_NOTES = ['Imported parking', 'Imported cinema'];
const PRE_LINK_NOTES = [EDIT_NOTE, DIALOG_DELETE_NOTE, ...BULK_NOTES];
const POST_LINK_IMPORT_NOTES = ['Imported fuel', 'Imported lunch'];
const IMPORTED_NOTES = [...PRE_LINK_NOTES, ...POST_LINK_IMPORT_NOTES];
const UNDO_NOTES = ['Undo bakery', 'Undo taxi', 'Undo books'];

// Rows 1-2 days ago are after the link day (3 days ago) in every timezone; 4+ days ago are before it.
// Same-day rows with the same amount are flagged as duplicates, so groups must not share a (day, amount) pair.
const buildCsv = ({ groups }: { groups: { notes: string[]; firstDaysAgo: number }[] }) =>
  [
    'Date,Amount,Description',
    ...groups.flatMap(({ notes, firstDaysAgo }) =>
      notes.map(
        (note, index) =>
          `${toCsvDate({ date: utcDaysAgo({ days: firstDaysAgo + index, hour: 12 }) })},-1${index}.5,${note}`,
      ),
    ),
  ].join('\n') + '\n';

const findByNote = async ({ api, accountId, note }: { api: APIRequestContext; accountId: string; note: string }) =>
  (await listAccountTransactions({ api, accountId })).find((tx) => tx.note === note);

test.describe('Bank-linked account: importing a file at any date', () => {
  test.describe.configure({ mode: 'serial' });
  test.use({ viewport: { width: 1440, height: 900 } });

  let api: APIRequestContext;
  let seamAccountId: string;
  let noLinkDayAccountId: string;
  let bankTxId: string;

  test.beforeAll(async ({ playwright }) => {
    await signUpAndVerify({ creds });
    api = await signInViaApi({ playwright, email: creds.email, password: creds.password });
    await completeOnboarding({ request: api, currencyCode: CURRENCY });

    const newAccount = async ({ name }: { name: string }) =>
      extractId(await createAccount({ request: api, name, currencyCode: CURRENCY, initialBalance: 1000 }));
    seamAccountId = await newAccount({ name: SEAM_ACCOUNT });
    noLinkDayAccountId = await newAccount({ name: NO_LINK_DAY_ACCOUNT });
    const seed = async ({ amount, note, time }: { amount: number; note: string; time: Date }) =>
      extractId(
        await createTransaction({
          request: api,
          accountId: seamAccountId,
          amount,
          note,
          transactionType: 'expense',
          time: time.toISOString(),
        }),
      );
    bankTxId = await seed({ amount: 23, note: BANK_NOTE, time: BANK_TIME });
    await seed({ amount: 17, note: POST_LINK_NOTE, time: POST_LINK_TIME });
  });

  test.afterAll(async () => {
    await api?.dispose();
  });

  test.beforeEach(async ({ page }) => {
    await fakeBankLink({ page, seamAccountId, plainBankAccountId: noLinkDayAccountId, bankTxId });
    await loginViaUI({ page, email: creds.email, password: creds.password });
  });

  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  // The backend sees manual accounts, so the balance stays only because the browser sends recalculateBalance: false.
  test('CSV import: rows on both sides of the link day all land, the bank note replaces the balance checkbox, the balance stays', async ({
    page,
  }) => {
    test.slow();
    const balanceBefore = await readBalance({ api, accountId: seamAccountId });
    await uploadCsv({
      page,
      content: buildCsv({
        groups: [
          { notes: PRE_LINK_NOTES, firstDaysAgo: 6 },
          { notes: POST_LINK_IMPORT_NOTES, firstDaysAgo: 1 },
        ],
      }),
    });
    await assignSingleCategory({ page });

    await openSingleAccountOptions({ page });
    await expect(page.getByRole('option', { name: new RegExp(NO_LINK_DAY_ACCOUNT) })).toBeEnabled();
    await page.getByRole('option', { name: new RegExp(SEAM_ACCOUNT) }).click();
    await assignSingleCurrency({ page, currency: CURRENCY });

    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('bank-balance-hint')).toBeVisible();
    await expect(page.getByText(BALANCE_TOGGLE_LABEL)).toHaveCount(0);

    await page.getByRole('button', { name: /^Import \d+ transactions?/ }).click();
    await expect(page.getByText('Import complete!')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText(`${IMPORTED_NOTES.length} transactions imported successfully`)).toBeVisible();

    const importedNotes = (await listAccountTransactions({ api, accountId: seamAccountId })).map((tx) => tx.note);
    expect(importedNotes).toEqual(expect.arrayContaining(IMPORTED_NOTES));
    await expect.poll(() => readBalance({ api, accountId: seamAccountId })).toBe(balanceBefore);
  });

  test('imported rows: listed on the account page, movable onto the link day, deletable from the dialog', async ({
    page,
  }) => {
    await page.goto(`/account/${seamAccountId}`);
    for (const note of IMPORTED_NOTES) {
      await expect(page.locator('[aria-haspopup="true"]').filter({ hasText: note }).first()).toBeVisible();
    }

    const edit = await openTransactionDialog({ page, rowText: EDIT_NOTE });
    await expect(edit.amountInput).toBeEnabled();
    await expect(edit.dateInput).toBeEnabled();
    await expect(edit.deleteButton).toBeVisible();

    await edit.dateInput.fill(toDateTimeInput({ date: SEAM_AT }));
    await edit.amountInput.fill('31');
    await edit.submitButton.click();
    await expect(edit.dialog).not.toBeVisible({ timeout: 10_000 });

    const saved = await findByNote({ api, accountId: seamAccountId, note: EDIT_NOTE });
    expect(Number(saved!.amount)).toBe(31);
    expect(new Date(saved!.time).getTime()).toBe(SEAM_AT.getTime());

    const remove = await openTransactionDialog({ page, rowText: DIALOG_DELETE_NOTE });
    await remove.deleteButton.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(remove.dialog).not.toBeVisible({ timeout: 10_000 });
    await expect
      .poll(async () => (await findByNote({ api, accountId: seamAccountId, note: DIALOG_DELETE_NOTE }))?.id)
      .toBeUndefined();
  });

  test('bulk delete: imported rows before the link day go together, a bank row in the selection blocks it', async ({
    page,
  }) => {
    await page.goto('/transactions');
    const rowCheckbox = ({ note }: { note: string }) =>
      page.locator('tbody tr[aria-haspopup="true"]').filter({ hasText: note }).getByRole('checkbox');
    const deleteButton = page.getByRole('button', { name: 'Delete', exact: true });

    for (const note of BULK_NOTES) await rowCheckbox({ note }).click();
    await expect(deleteButton).toBeEnabled();

    await rowCheckbox({ note: BANK_NOTE }).click();
    await expect(deleteButton).toBeDisabled();
    await rowCheckbox({ note: BANK_NOTE }).click();
    await expect(deleteButton).toBeEnabled();

    await deleteButton.click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText(`${BULK_NOTES.length} transactions moved to Trash`)).toBeVisible();

    const remainingNotes = (await listAccountTransactions({ api, accountId: seamAccountId })).map((tx) => tx.note);
    for (const note of BULK_NOTES) expect(remainingNotes).not.toContain(note);
    expect(remainingNotes).toContain(BANK_NOTE);
  });

  test('payment legs: a hand-entered main row stays editable on either side of the link day, a bank-delivered one is locked', async ({
    page,
  }) => {
    await page.goto(`/account/${seamAccountId}`);

    const afterLink = await openTransactionDialog({ page, rowText: POST_LINK_NOTE });
    await expect(afterLink.amountInput).toBeEnabled();
    await expect(afterLink.deleteButton).toBeVisible();
    await afterLink.severalAccountsPill.click();
    await expect(afterLink.dialog.getByRole('button', { name: SYNCED_LOCK })).toHaveCount(0);
    await expect(afterLink.accountSelect({ name: SEAM_ACCOUNT }).first()).toBeEnabled();
    await page.goto(`/account/${seamAccountId}`);

    const bank = await openTransactionDialog({ page, rowText: BANK_NOTE });
    await bank.severalAccountsPill.click();
    await expect(bank.dialog.getByRole('button', { name: SYNCED_LOCK })).toBeVisible();
    await expect(bank.dialog.getByText(SYNCED_LEGS_HINT)).toBeVisible();
    await page.goto(`/account/${seamAccountId}`);

    const imported = await openTransactionDialog({ page, rowText: EDIT_NOTE });
    await imported.severalAccountsPill.click();
    await expect(imported.dialog.getByRole('button', { name: SYNCED_LOCK })).toHaveCount(0);
    await expect(imported.accountSelect({ name: SEAM_ACCOUNT }).first()).toBeEnabled();
  });

  test('undo the import from import history: its rows on both sides of the link day go, the balance stays', async ({
    page,
  }) => {
    test.slow();
    const balanceBefore = await readBalance({ api, accountId: seamAccountId });

    await importCsvIntoAccount({
      page,
      content: buildCsv({ groups: [{ notes: UNDO_NOTES, firstDaysAgo: 2 }] }),
      accountName: SEAM_ACCOUNT,
      currency: CURRENCY,
    });
    await expect(page.getByText(`${UNDO_NOTES.length} transactions imported successfully`)).toBeVisible();
    const importedNotes = (await listAccountTransactions({ api, accountId: seamAccountId })).map((tx) => tx.note);
    expect(importedNotes).toEqual(expect.arrayContaining(UNDO_NOTES));
    await expect.poll(() => readBalance({ api, accountId: seamAccountId })).toBe(balanceBefore);

    await page.goto('/settings/data-management/import/history');
    await page
      .getByRole('listitem')
      .filter({ hasText: new RegExp(`(^|\\D)${UNDO_NOTES.length} transactions\\b`) })
      .getByRole('button', { name: 'Delete import' })
      .click();
    const confirm = page.getByRole('alertdialog');
    await expect(
      confirm.getByText(`This will permanently delete ${UNDO_NOTES.length} transactions from this import.`),
    ).toBeVisible();
    await confirm.getByRole('button', { name: 'Delete import' }).click();
    await expect(page.getByText(`Deleted ${UNDO_NOTES.length} transactions`)).toBeVisible({ timeout: 30_000 });

    const remainingNotes = async () =>
      (await listAccountTransactions({ api, accountId: seamAccountId })).map((tx) => tx.note);
    await expect
      .poll(async () => (await remainingNotes()).filter((note) => UNDO_NOTES.includes(note ?? '')), { timeout: 30_000 })
      .toEqual([]);
    expect(await remainingNotes()).toEqual(
      expect.arrayContaining([EDIT_NOTE, BANK_NOTE, POST_LINK_NOTE, ...POST_LINK_IMPORT_NOTES]),
    );
    await expect.poll(() => readBalance({ api, accountId: seamAccountId })).toBe(balanceBefore);

    await page.goto(`/account/${seamAccountId}`);
    await expect(page.locator('[aria-haspopup="true"]').filter({ hasText: EDIT_NOTE }).first()).toBeVisible();
    for (const note of UNDO_NOTES) {
      await expect(page.locator('[aria-haspopup="true"]').filter({ hasText: note })).toHaveCount(0);
    }
  });
});
