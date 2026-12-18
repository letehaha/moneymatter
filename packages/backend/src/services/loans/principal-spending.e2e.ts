import type { RecordId } from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import * as helpers from '@tests/helpers';

const createLoan = ({
  initialBalance = 10_000,
  currencyCode = global.BASE_CURRENCY_CODE,
  countPrincipalAsSpending,
}: {
  initialBalance?: number;
  currencyCode?: string;
  countPrincipalAsSpending?: boolean;
} = {}) =>
  helpers.createLoan({
    payload: helpers.buildCreateLoanPayload({
      initialBalance,
      originalPrincipal: initialBalance,
      currencyCode,
      ...(countPrincipalAsSpending !== undefined ? { countPrincipalAsSpending } : {}),
    }),
    raw: true,
  });

const createUsdAccount = async () => (await helpers.createAccountWithNewCurrency({ currency: 'USD' })).account;

const flagOf = async ({ id }: { id: string }) =>
  (await helpers.getTransactions({ raw: true })).find((tx) => tx.id === id)!.countPrincipalAsSpending;

const readTransactions = () => helpers.getTransactions({ raw: true });

const categoryOf = async ({ id, cookies }: { id: string; cookies?: string }) => {
  const txs = cookies ? await helpers.asUser({ cookies, fn: readTransactions }) : await readTransactions();
  return txs.find((tx) => tx.id === id)?.categoryId;
};

const joinAsHouseholdMember = async ({ loanId, loanInterest }: { loanId: string; loanInterest?: number }) => {
  const owner = await helpers.findAppUserByEmail({ email: 'test1@test.local' });
  const member = await helpers.provisionSecondUserWithBaseCurrency();
  const invitation = await helpers.createHouseholdInvitation({ ownerUserId: owner.id, inviteeEmail: member.email });
  const payment = await helpers.asUser({
    cookies: member.cookies,
    fn: async () => {
      await helpers.acceptShareInvitation({ token: invitation.token, raw: true });
      const memberAccount = await helpers.createAccount({ raw: true });
      const memberCategory = await helpers.addCustomCategory({ name: 'Member loan', color: '#888888', raw: true });
      return helpers.payLoan({
        accountId: memberAccount.id,
        loanId,
        amount: 300,
        principal: 200,
        categoryId: memberCategory.id,
        loanInterest,
      });
    },
  });
  return { owner, member, payment };
};

describe('countPrincipalAsSpending lifecycle', () => {
  it('defaults to true, seeds a created payment from the loan setting, and an explicit value overrides it', async () => {
    const defaultLoan = await createLoan();
    const loan = await createLoan({ countPrincipalAsSpending: false });
    const account = await helpers.createAccount({ raw: true });

    const defaulted = await helpers.payLoan({
      accountId: account.id,
      loanId: defaultLoan.id,
      amount: 300,
      principal: 200,
    });
    const seeded = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    const overridden = await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 300,
      principal: 200,
      countPrincipalAsSpending: true,
    });

    expect(defaultLoan.loanDetails.countPrincipalAsSpending).toBe(true);
    expect(defaulted.cashLeg.countPrincipalAsSpending).toBe(true);
    expect(loan.loanDetails.countPrincipalAsSpending).toBe(false);
    expect(seeded.cashLeg.countPrincipalAsSpending).toBe(false);
    expect(overridden.cashLeg.countPrincipalAsSpending).toBe(true);
    // The loan leg is never a spending row, so it keeps the default.
    expect(seeded.loanLeg.countPrincipalAsSpending).toBe(true);
  });

  it('keeps true on a cross-currency payment when creating or editing it asks for false', async () => {
    const loan = await createLoan({ currencyCode: 'USD', countPrincipalAsSpending: false });
    const account = await helpers.createAccount({ raw: true });

    const { cashLeg } = await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 300,
      principal: 50,
      countPrincipalAsSpending: false,
    });
    expect(cashLeg.countPrincipalAsSpending).toBe(true);

    const [edited] = await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { countPrincipalAsSpending: false },
      raw: true,
    });
    expect(edited.countPrincipalAsSpending).toBe(true);
    expect(await flagOf({ id: cashLeg.id })).toBe(true);
  });

  it('seeds bulk-linked payments in the loan currency from the loan setting, keeping cross-currency ones true', async () => {
    const loan = await createLoan({ countPrincipalAsSpending: false });
    const account = await helpers.createAccount({ raw: true });
    const usdAccount = await createUsdAccount();
    const sameCurrency = await helpers.createExpense({ accountId: account.id, amount: 100 });
    const crossCurrency = await helpers.createExpense({ accountId: usdAccount.id, amount: 100 });

    await helpers.linkLoanPayments({ id: loan.id, transactionIds: [sameCurrency.id, crossCurrency.id], raw: true });

    expect(await flagOf({ id: sameCurrency.id })).toBe(false);
    expect(await flagOf({ id: crossCurrency.id })).toBe(true);
  });

  it('changes the flag through PUT /transactions/:id and resets it when the payment moves to a loan in another currency', async () => {
    const loan = await createLoan();
    const usdLoan = await createLoan({ currencyCode: 'USD' });
    const account = await helpers.createAccount({ raw: true });
    const { cashLeg } = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });

    const [edited] = await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { countPrincipalAsSpending: false },
      raw: true,
    });
    expect(edited.countPrincipalAsSpending).toBe(false);

    const [moved] = await helpers.updateTransaction({
      id: cashLeg.id,
      payload: { destinationAccountId: usdLoan.id as RecordId, destinationAmount: 50 },
      raw: true,
    });
    expect(moved.countPrincipalAsSpending).toBe(true);
  });

  it('resets the flag when the payment is unlinked back into a plain expense', async () => {
    const loan = await createLoan({ countPrincipalAsSpending: false });
    const account = await helpers.createAccount({ raw: true });
    const { cashLeg } = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    expect(cashLeg.countPrincipalAsSpending).toBe(false);

    await helpers.unlinkLoanPayment({ id: loan.id, transactionId: cashLeg.id, raw: true });

    expect(await flagOf({ id: cashLeg.id })).toBe(true);
  });

  it("applies the loan setting to all of that loan's payments in its currency only when asked", async () => {
    const loan = await createLoan();
    const otherLoan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const usdAccount = await createUsdAccount();

    const split = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    const unsplit = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    const crossCurrency = await helpers.payLoan({
      accountId: usdAccount.id,
      loanId: loan.id,
      amount: 50,
      principal: 150,
    });
    const otherLoanPayment = await helpers.payLoan({ accountId: account.id, loanId: otherLoan.id, amount: 100 });

    const settingOnly = await helpers.updateLoan({
      id: loan.id,
      payload: { countPrincipalAsSpending: false },
      raw: true,
    });
    expect(settingOnly.loanDetails.countPrincipalAsSpending).toBe(false);
    expect(settingOnly.paymentsCount).toBe(3);
    expect(settingOnly.sameCurrencyPaymentsCount).toBe(2);
    expect(await flagOf({ id: split.cashLeg.id })).toBe(true);

    await helpers.updateLoan({ id: loan.id, payload: { applyToExistingPayments: true }, raw: true });

    const transactions = await helpers.getTransactions({ raw: true });
    const flag = (id: string) => transactions.find((tx) => tx.id === id)!.countPrincipalAsSpending;
    expect(flag(split.cashLeg.id)).toBe(false);
    expect(flag(unsplit.cashLeg.id)).toBe(false);
    expect(flag(crossCurrency.cashLeg.id)).toBe(true);
    expect(flag(otherLoanPayment.cashLeg.id)).toBe(true);

    const [listed] = (await helpers.getLoans({ raw: true })).filter((entry) => entry.id === loan.id);
    expect(listed!.sameCurrencyPaymentsCount).toBe(2);
  });

  it('applies the loan setting both ways, to trashed payments too, while the count leaves them out', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const kept = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    const trashed = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    expect((await helpers.deleteTransaction({ id: trashed.cashLeg.id })).statusCode).toBe(200);
    const trashedFlag = async () =>
      (await helpers.getTrash({ raw: true }))
        .flatMap((entry) => entry.transactions)
        .find((tx) => tx.id === trashed.cashLeg.id)!.countPrincipalAsSpending;

    const turnedOff = await helpers.updateLoan({
      id: loan.id,
      payload: { countPrincipalAsSpending: false, applyToExistingPayments: true },
      raw: true,
    });
    expect(turnedOff.sameCurrencyPaymentsCount).toBe(1);
    expect(await flagOf({ id: kept.cashLeg.id })).toBe(false);
    expect(await trashedFlag()).toBe(false);

    const turnedOn = await helpers.updateLoan({
      id: loan.id,
      payload: { countPrincipalAsSpending: true, applyToExistingPayments: true },
      raw: true,
    });
    expect(turnedOn.loanDetails.countPrincipalAsSpending).toBe(true);
    expect(await flagOf({ id: kept.cashLeg.id })).toBe(true);
    expect(await trashedFlag()).toBe(true);
  });

  it("seeds and applies the loan setting only to the loan owner's payments, a household member's payment stays true", async () => {
    const loan = await createLoan({ countPrincipalAsSpending: false });
    const account = await helpers.createAccount({ raw: true });
    const ownPayment = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    const { owner, member, payment: memberPayment } = await joinAsHouseholdMember({ loanId: loan.id });

    expect(ownPayment.cashLeg.countPrincipalAsSpending).toBe(false);
    expect(memberPayment.cashLeg.userId).not.toBe(owner.id);
    expect(memberPayment.loanLeg.userId).toBe(owner.id);
    expect(memberPayment.cashLeg.countPrincipalAsSpending).toBe(true);

    const updated = await helpers.updateLoan({
      id: loan.id,
      payload: { countPrincipalAsSpending: false, applyToExistingPayments: true },
      raw: true,
    });

    expect(updated.sameCurrencyPaymentsCount).toBe(1);
    expect(await helpers.asUser({ cookies: member.cookies, fn: () => flagOf({ id: memberPayment.cashLeg.id }) })).toBe(
      true,
    );

    // Categories are per-user: each leg of a member's payment is filed under its own owner's categories.
    const legCategories = async ({ cashLeg, loanLeg }: { cashLeg: { id: string }; loanLeg: { id: string } }) => [
      await categoryOf({ id: cashLeg.id, cookies: member.cookies }),
      await categoryOf({ id: loanLeg.id }),
    ];
    const [loanDefault, ownerOther, ownerDefaultCategoryId] = await Promise.all([
      helpers.addCustomCategory({ name: 'Loan default', color: '#123456', raw: true }),
      helpers.addCustomCategory({ name: 'Owner other', color: '#654321', raw: true }),
      helpers.getUserDefaultCategoryId(),
    ]);
    await helpers.updateLoan({ id: loan.id, payload: { defaultCategoryId: loanDefault.id }, raw: true });

    const memberPay = ({ categoryId }: { categoryId?: string } = {}) =>
      helpers.asUser({
        cookies: member.cookies,
        fn: () =>
          helpers.payLoan({
            accountId: memberPayment.cashLeg.accountId,
            loanId: loan.id,
            amount: 100,
            categoryId,
            omitCategory: !categoryId,
          }),
      });
    const memberDefaultCategoryId = await helpers.asUser({
      cookies: member.cookies,
      fn: () => helpers.getUserDefaultCategoryId(),
    });
    const memberCategoryId = memberPayment.cashLeg.categoryId!;
    const omitted = await memberPay();
    const picked = await memberPay({ categoryId: memberCategoryId });
    expect({ omitted: await legCategories(omitted), picked: await legCategories(picked) }).toEqual({
      omitted: [memberDefaultCategoryId, loanDefault.id],
      picked: [memberCategoryId, loanDefault.id],
    });

    await helpers.updateLoan({ id: loan.id, payload: { defaultCategoryId: null }, raw: true });
    const ownerDefaulted = await memberPay();
    expect(await legCategories(ownerDefaulted)).toEqual([memberDefaultCategoryId, ownerDefaultCategoryId]);

    // A member's edit of their cash leg leaves the owner's loan leg alone.
    await helpers.asUser({
      cookies: member.cookies,
      fn: () =>
        helpers.updateTransaction({
          id: picked.cashLeg.id,
          payload: { categoryId: memberDefaultCategoryId },
          raw: true,
        }),
    });
    expect(await legCategories(picked)).toEqual([memberDefaultCategoryId, loanDefault.id]);

    // On a same-user payment both legs follow the edit.
    await helpers.updateTransaction({ id: ownPayment.cashLeg.id, payload: { categoryId: ownerOther.id }, raw: true });
    expect([await categoryOf({ id: ownPayment.cashLeg.id }), await categoryOf({ id: ownPayment.loanLeg.id })]).toEqual([
      ownerOther.id,
      ownerOther.id,
    ]);

    // Recategorizing moves the owner's loan leg only.
    await helpers.updateLoan({
      id: loan.id,
      payload: { defaultCategoryId: loanDefault.id, recategorizePastPayments: true },
      raw: true,
    });
    expect(await legCategories(ownerDefaulted)).toEqual([memberDefaultCategoryId, loanDefault.id]);
  });
});

/** One plan period with a line on a fresh category, every report read over that period. */
const setupReports = async ({ currencyCode }: { currencyCode?: string } = {}) => {
  const account = currencyCode
    ? (await helpers.createAccountWithNewCurrency({ currency: currencyCode })).account
    : await helpers.createAccount({ raw: true });
  const [loan, housing] = await Promise.all([
    createLoan({ currencyCode }),
    helpers.addCustomCategory({ name: 'Housing', color: '#123456', raw: true }),
  ]);
  const { plan } = await helpers.createBudgetPlan({
    payload: { accountIds: [account.id], epochDate: helpers.budgetPeriodStart({ monthsAgo: 2 }) },
    raw: true,
  });
  const [period] = await helpers.listBudgetPlanPeriods({ planId: plan.id, raw: true });
  const line = await helpers.createBudgetPlanLine({
    planId: plan.id,
    payload: { name: 'Housing', categoryIds: [housing.id], activeFrom: period!.startDate },
    raw: true,
  });
  const tracker = await helpers.createTracker({ name: 'Housing', raw: true });
  const time = new Date(Date.parse(`${period!.startDate}T12:00:00.000Z`)).toISOString();

  const pay = async ({
    amount,
    principal,
    countPrincipalAsSpending,
  }: {
    amount: number;
    principal: number;
    countPrincipalAsSpending: boolean;
  }) => {
    const { cashLeg } = await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount,
      principal,
      categoryId: housing.id,
      time,
      countPrincipalAsSpending,
    });
    await helpers.addTransactionsToTracker({ id: tracker.id, payload: { transactionIds: [cashLeg.id] }, raw: true });
    return cashLeg;
  };

  const readSpending = async () => {
    const window = { from: period!.startDate, to: period!.endDate };
    const [cashFlow, byCategory, trackerStats, trackerSpending, view, lineTransactions, cumulative, pivot] =
      await Promise.all([
        helpers.getCashFlow({ ...window, granularity: 'monthly', raw: true }),
        helpers.getSpendingsByCategories({ ...window, raw: true }),
        helpers.getTrackerStats({ id: tracker.id, raw: true }),
        helpers.getTrackerSpendingStats({ id: tracker.id, raw: true }),
        helpers.getBudgetPlanPeriodView({ planId: plan.id, periodId: period!.id, raw: true }),
        helpers.getBudgetLineTransactions({ planId: plan.id, periodId: period!.id, lineId: line.id, raw: true }),
        helpers.getCumulativeData({ ...window, metric: 'expenses', raw: true }),
        helpers.getPivotReport({
          ...window,
          granularity: 'monthly',
          rowDimension: 'category',
          measure: 'expense',
          raw: true,
        }),
      ]);
    return {
      cashFlow: cashFlow.totals.expenses,
      byCategory: (byCategory as Record<string, { amount: number }>)[housing.id]?.amount ?? 0,
      tracker: trackerStats!.summary.actualExpense,
      // One payment, so its day is the biggest one.
      trackerSpending: trackerSpending.biggestDay?.expense ?? 0,
      // In the payment's own currency, not the base one.
      trackerNativeSpending: trackerSpending.spendingsByCurrency[0]?.amount ?? 0,
      cumulative: cumulative.currentPeriod.total,
      pivot: pivot.grandTotal,
      plan: 0 - view.lines.find((entry) => entry.lineId === line.id)!.activity,
      planTransactionIds: lineTransactions.transactions.map((tx) => tx.id),
    };
  };

  return { pay, readSpending, account, loan, time, window: { from: period!.startDate, to: period!.endDate } };
};

const summariesOf = async ({ loanId }: { loanId: string }) => ({
  single: (await helpers.getLoanById({ id: loanId, raw: true })).paymentsSummary,
  listed: (await helpers.getLoans({ raw: true })).find((row) => row.id === loanId)?.paymentsSummary,
});

describe('paymentsSummary', () => {
  it('is zero for a loan without payments, on the create, detail and list responses', async () => {
    const loan = await createLoan();
    const zero = { totalPaid: 0, principalPaid: 0, interestPaid: 0, unsplitPaid: 0 };

    expect(loan.paymentsSummary).toEqual(zero);
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).firstPaymentAt).toBeNull();
    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: zero, listed: zero });
  });

  it('sums the cash paid and the principal of payments in the loan currency, the same on detail and list', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });

    await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 300.25,
      principal: 200.1,
      time: '2026-03-01T10:00:00.000Z',
    });
    await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 150,
      principal: 150,
      time: '2026-02-01T10:00:00.000Z',
    });
    expect((await helpers.getLoanById({ id: loan.id, raw: true })).firstPaymentAt).toBe('2026-02-01T10:00:00.000Z');
    const expected = { totalPaid: 450.25, principalPaid: 350.1, interestPaid: 0, unsplitPaid: 100.15 };

    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: expected, listed: expected });
  });

  it('counts a cross-currency payment at its loan-leg amount in both sums', async () => {
    const loan = await createLoan({ currencyCode: 'USD' });
    const account = await helpers.createAccount({ raw: true });

    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 50 });
    const expected = { totalPaid: 50, principalPaid: 50, interestPaid: 0, unsplitPaid: 0 };

    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: expected, listed: expected });
  });

  it('sums a same-currency payment at its cash leg and a cross-currency one at its loan leg on one loan', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const usdAccount = await createUsdAccount();

    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    await helpers.payLoan({ accountId: usdAccount.id, loanId: loan.id, amount: 80, principal: 50 });
    const expected = { totalPaid: 350, principalPaid: 250, interestPaid: 0, unsplitPaid: 100 };

    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: expected, listed: expected });
  });

  it('gives each listed loan its own summary, zero for the loan without payments', async () => {
    const paidLoan = await createLoan();
    const unpaidLoan = await createLoan();
    const account = await helpers.createAccount({ raw: true });

    await helpers.payLoan({ accountId: account.id, loanId: paidLoan.id, amount: 300, principal: 200 });

    const listed = await helpers.getLoans({ raw: true });
    expect(listed.find((row) => row.id === paidLoan.id)?.paymentsSummary).toEqual({
      totalPaid: 300,
      principalPaid: 200,
      interestPaid: 0,
      unsplitPaid: 100,
    });
    expect(listed.find((row) => row.id === unpaidLoan.id)?.paymentsSummary).toEqual({
      totalPaid: 0,
      principalPaid: 0,
      interestPaid: 0,
      unsplitPaid: 0,
    });
  });

  it('leaves a trashed payment out', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });

    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200 });
    const { cashLeg } = await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100, principal: 80 });
    expect((await helpers.deleteTransaction({ id: cashLeg.id })).statusCode).toBe(200);
    const expected = { totalPaid: 300, principalPaid: 200, interestPaid: 0, unsplitPaid: 100 };

    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: expected, listed: expected });
  });

  it('splits the cash paid into principal, interest, payments without interest and other charges', async () => {
    const loan = await createLoan();
    const account = await helpers.createAccount({ raw: true });
    const usdAccount = await createUsdAccount();

    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 300, principal: 200, loanInterest: 40 });
    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 250, principal: 150 });
    await helpers.payLoan({ accountId: account.id, loanId: loan.id, amount: 100 });
    await helpers.payLoan({ accountId: usdAccount.id, loanId: loan.id, amount: 80, principal: 50 });
    await joinAsHouseholdMember({ loanId: loan.id, loanInterest: 40 });
    const expected = { totalPaid: 900, principalPaid: 700, interestPaid: 40, unsplitPaid: 100 };

    expect(await summariesOf({ loanId: loan.id })).toEqual({ single: expected, listed: expected });
  });
});

describe('spending reports', () => {
  it('count only the non-principal part while countPrincipalAsSpending is false, and the whole payment once it is true', async () => {
    const { pay, readSpending, account, loan, time, window } = await setupReports();
    const cashLeg = await pay({ amount: 300, principal: 200, countPrincipalAsSpending: false });
    // All principal, so it drops out of every report.
    await pay({ amount: 300, principal: 300, countPrincipalAsSpending: false });

    expect(await readSpending()).toEqual({
      cashFlow: 100,
      byCategory: 100,
      tracker: 100,
      trackerSpending: 100,
      trackerNativeSpending: 100,
      cumulative: 100,
      pivot: 100,
      plan: 100,
      planTransactionIds: [cashLeg.id],
    });

    await helpers.updateTransaction({ id: cashLeg.id, payload: { countPrincipalAsSpending: true }, raw: true });

    expect(await readSpending()).toEqual({
      cashFlow: 300,
      byCategory: 300,
      tracker: 300,
      trackerSpending: 300,
      trackerNativeSpending: 300,
      cumulative: 300,
      pivot: 300,
      plan: 300,
      planTransactionIds: [cashLeg.id],
    });

    // A payment saved without a category is filed under the default category, so category reports match cash flow.
    const userDefaultCategoryId = await helpers.getUserDefaultCategoryId();
    const uncategorized = await helpers.payLoan({
      accountId: account.id,
      loanId: loan.id,
      amount: 300,
      principal: 200,
      time,
      countPrincipalAsSpending: false,
      omitCategory: true,
    });
    expect({ cash: uncategorized.cashLeg.categoryId, loan: uncategorized.loanLeg.categoryId }).toEqual({
      cash: userDefaultCategoryId,
      loan: userDefaultCategoryId,
    });

    const readByCategory = async () => {
      const [cashFlow, all, onlyDefault] = await Promise.all([
        helpers.getCashFlow({ ...window, granularity: 'monthly', raw: true }),
        helpers.getSpendingsByCategories({ ...window, raw: true }),
        helpers.getSpendingsByCategories({ ...window, categoryIds: [userDefaultCategoryId], raw: true }),
      ]);
      return {
        cashFlow: cashFlow.totals.expenses,
        allCategories: Object.values(all as Record<string, { amount: number }>).reduce(
          (sum, bucket) => sum + bucket.amount,
          0,
        ),
        defaultCategory: (onlyDefault as Record<string, { amount: number }>)[userDefaultCategoryId]?.amount ?? 0,
      };
    };

    expect(await readByCategory()).toEqual({ cashFlow: 400, allCategories: 400, defaultCategory: 100 });

    await helpers.updateTransaction({
      id: uncategorized.cashLeg.id,
      payload: { countPrincipalAsSpending: true },
      raw: true,
    });

    expect(await readByCategory()).toEqual({ cashFlow: 600, allCategories: 600, defaultCategory: 300 });
  });

  it('count only the non-principal part of a payment in a non-base currency, in the base currency', async () => {
    const { pay, readSpending } = await setupReports({ currencyCode: 'USD' });
    const amount = 500;
    const principal = 400;
    const cashLeg = await pay({ amount, principal, countPrincipalAsSpending: false });
    expect(Number(cashLeg.refAmount)).not.toBe(amount);

    const expected = Math.round((Number(cashLeg.refAmount) * 100 * (amount - principal)) / amount) / 100;
    expect(await readSpending()).toEqual({
      cashFlow: expected,
      byCategory: expected,
      tracker: expected,
      trackerSpending: expected,
      trackerNativeSpending: amount - principal,
      cumulative: expected,
      pivot: expected,
      plan: expected,
      planTransactionIds: [cashLeg.id],
    });
  });
});

describe('GET /stats/loan-principal-out-of-spending', () => {
  it('sums the principal of the payments that leave it out of spending, zero without them', async () => {
    const { pay, window } = await setupReports();
    await pay({ amount: 500, principal: 400, countPrincipalAsSpending: true });
    expect((await helpers.getLoanPrincipalOutOfSpending({ ...window, raw: true })).amount).toBe(0);

    await pay({ amount: 300, principal: 200, countPrincipalAsSpending: false });
    await pay({ amount: 150, principal: 150, countPrincipalAsSpending: false });

    expect((await helpers.getLoanPrincipalOutOfSpending({ ...window, raw: true })).amount).toBe(350);
  });

  it('rejects a request without the end of the window', async () => {
    const response = await helpers.getLoanPrincipalOutOfSpending({ from: '2026-01-01' });

    expect(response.statusCode).toBe(422);
  });
});
