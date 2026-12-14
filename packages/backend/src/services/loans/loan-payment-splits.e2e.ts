import { type RecordId } from '@bt/shared/types';
import { generateRandomRecordId } from '@common/lib/record-id-helpers';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

type Row = Record<string, unknown>;

const TIMEOUT = 60_000;

const at = ({ date }: { date: string }) => new Date(`${date}T12:00:00.000Z`).toISOString();

const createLoan = (overrides: Record<string, unknown> = {}) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({
      initialBalance: 10_000,
      originalPrincipal: 10_000,
      currencyCode: global.BASE_CURRENCY_CODE,
      ...overrides,
    }),
    raw: true,
  });

/** Flips the loan leg of `transferId` to planned through a backup round-trip; no write path makes a planned leg. */
const makeLoanLegPlanned = async ({ transferId }: { transferId: string }) => {
  const exported = await helpers.exportBackup();
  expect(exported.statusCode).toBe(200);

  const { files } = helpers.parseBackupArchive({ buffer: exported.body });
  const transactions = JSON.parse(files.get('data/transactions.json')!.toString('utf8')) as Row[];
  for (const row of transactions) {
    if (row.transferId === transferId) row.isPlanned = true;
  }
  files.set('data/transactions.json', Buffer.from(JSON.stringify(transactions)));

  const restore = await helpers.restoreBackup({ fileContent: await helpers.repackBackup({ files }) });
  expect(restore.statusCode).toBe(200);
  expect((await helpers.waitForRestore({ jobId: restore.jobId! })).status).toBe('completed');
};

describe('GET /loans/:id/payment-splits', () => {
  it(
    'lists every payment oldest first with its split status, leaving out planned and deleted ones',
    async () => {
      const loan = await createLoan();
      const account = await helpers.createAccount({ raw: true });

      expect(await helpers.getLoanPaymentSplits({ id: loan.id, raw: true })).toEqual([]);

      const pay = (params: { amount: number; principal?: number; loanInterest?: number; time: string }) =>
        helpers.payLoan({ accountId: account.id, loanId: loan.id, ...params });

      // Created out of order to prove the response sorts by time.
      const missingInterest = await pay({ amount: 300, principal: 200, time: at({ date: '2024-02-10' }) });
      const split = await pay({ amount: 300, principal: 200, loanInterest: 40, time: at({ date: '2024-01-05' }) });
      const sameMonth = await pay({ amount: 250, principal: 200, loanInterest: 50, time: at({ date: '2024-01-20' }) });
      const deleted = await pay({ amount: 100, principal: 100, time: at({ date: '2024-03-01' }) });
      const planned = await pay({ amount: 120, principal: 100, loanInterest: 20, time: at({ date: '2024-03-05' }) });

      await helpers.addUserCurrencies({ currencyCodes: ['USD'] });
      const usdAccount = await helpers.createAccount({
        payload: helpers.buildAccountPayload({ currencyCode: 'USD' }),
        raw: true,
      });
      const crossCurrency = await helpers.payLoan({
        accountId: usdAccount.id,
        loanId: loan.id,
        amount: 100,
        principal: 90,
        time: at({ date: '2024-04-01' }),
      });

      const expense = await helpers.createExpense({ accountId: account.id, amount: 150 });
      await helpers.linkLoanPayments({ id: loan.id, transactionIds: [expense.id], raw: true });

      expect((await helpers.deleteTransaction({ id: deleted.cashLeg.id })).statusCode).toBe(200);
      await makeLoanLegPlanned({ transferId: planned.loanLeg.transferId! });

      const splits = await helpers.getLoanPaymentSplits({ id: loan.id, raw: true });
      const linkedLeg = (await helpers.getTransactions({ accountIds: [loan.id], raw: true })).find(
        (tx) => Number(tx.amount) === 150,
      )!;

      expect(splits).toEqual([
        {
          id: split.loanLeg.id,
          transferId: split.loanLeg.transferId,
          time: at({ date: '2024-01-05' }),
          status: 'split',
          total: 300,
          principal: 200,
          interest: 40,
          fees: 60,
        },
        {
          id: sameMonth.loanLeg.id,
          transferId: sameMonth.loanLeg.transferId,
          time: at({ date: '2024-01-20' }),
          status: 'split',
          total: 250,
          principal: 200,
          interest: 50,
          fees: 0,
        },
        {
          id: missingInterest.loanLeg.id,
          transferId: missingInterest.loanLeg.transferId,
          time: at({ date: '2024-02-10' }),
          status: 'missing_interest',
          total: 300,
          principal: 200,
          interest: null,
          fees: null,
        },
        {
          id: crossCurrency.loanLeg.id,
          transferId: crossCurrency.loanLeg.transferId,
          time: at({ date: '2024-04-01' }),
          status: 'other_currency',
          total: 90,
          principal: 90,
          interest: null,
          fees: null,
        },
        {
          id: linkedLeg.id,
          transferId: linkedLeg.transferId,
          time: new Date(linkedLeg.time).toISOString(),
          status: 'not_split',
          total: 150,
          principal: 150,
          interest: null,
          fees: null,
        },
      ]);

      const zeroRateLoan = await createLoan({ interestRate: 0 });
      const zeroRatePayment = await helpers.payLoan({
        accountId: account.id,
        loanId: zeroRateLoan.id,
        amount: 100,
        time: at({ date: '2024-05-01' }),
      });

      // The rate_change event is stamped "now", so the next payment is dated just after it.
      await helpers.updateLoan({ id: zeroRateLoan.id, payload: { interestRate: 5 }, raw: true });
      const afterChangeTime = new Date(Date.now() + 1_000).toISOString();
      const afterChangePayment = await helpers.payLoan({
        accountId: account.id,
        loanId: zeroRateLoan.id,
        amount: 100,
        time: afterChangeTime,
      });

      expect(await helpers.getLoanPaymentSplits({ id: zeroRateLoan.id, raw: true })).toEqual([
        {
          id: zeroRatePayment.loanLeg.id,
          transferId: zeroRatePayment.loanLeg.transferId,
          time: at({ date: '2024-05-01' }),
          status: 'split',
          total: 100,
          principal: 100,
          interest: 0,
          fees: 0,
        },
        {
          id: afterChangePayment.loanLeg.id,
          transferId: afterChangePayment.loanLeg.transferId,
          time: afterChangeTime,
          status: 'not_split',
          total: 100,
          principal: 100,
          interest: null,
          fees: null,
        },
      ]);
    },
    TIMEOUT,
  );

  it("returns 404 for an unknown id, a non-loan account and another user's loan", async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });

    expect((await helpers.getLoanPaymentSplits({ id: generateRandomRecordId() })).statusCode).toBe(404);
    expect((await helpers.getLoanPaymentSplits({ id: account.id as RecordId })).statusCode).toBe(404);

    const secondUser = await helpers.signUpSecondUser();
    const foreign = await helpers.asUser({
      cookies: secondUser.cookies,
      fn: () => helpers.getLoanPaymentSplits({ id: loan.id }),
    });
    expect(foreign.statusCode).toBe(404);
  });
});
