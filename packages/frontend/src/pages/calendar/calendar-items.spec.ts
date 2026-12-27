import type { SubscriptionListItem } from '@/api/subscriptions';
import {
  ACCOUNT_CATEGORIES,
  SUBSCRIPTION_PERIOD_STATUSES,
  type RecordId,
  type SubscriptionOccurrence,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import { addDays, format, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';

import {
  amountIn,
  buildCalendarItems,
  buildMonthGridDays,
  buildPeriodSummary,
  buildOverdueSubscriptionItems,
  getItemActions,
  groupItemsByDay,
  isNegativeBalanceAlarming,
  isOccurrenceActionable,
  sumItems,
} from './calendar-items';

const today = new Date();
const key = ({ date }: { date: Date }) => format(date, 'yyyy-MM-dd');
const todayKey = key({ date: today });
const A1 = 'a1' as RecordId;

const tx = (overrides: Record<string, unknown>) =>
  ({
    id: 'tx',
    amount: 10,
    refAmount: 10,
    transactionType: TRANSACTION_TYPES.expense,
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    time: today,
    isPlanned: false,
    currencyCode: 'USD',
    accountId: 'a1',
    categoryId: 'c1',
    ...overrides,
  }) as unknown as TransactionModel;

const occurrence = (overrides: Record<string, unknown>) =>
  ({
    subscriptionId: 's1',
    name: 'Netflix',
    date: todayKey,
    transactionType: TRANSACTION_TYPES.expense,
    accountId: 'a1',
    categoryId: null,
    amount: 15,
    currencyCode: 'USD',
    refAmount: 15,
    dueDate: overrides.date ?? todayKey,
    ...overrides,
  }) as unknown as SubscriptionOccurrence;

const subscription = ({
  dueDate,
  accountId = 'a1',
  status = SUBSCRIPTION_PERIOD_STATUSES.upcoming,
}: {
  dueDate: string;
  accountId?: string | null;
  status?: SUBSCRIPTION_PERIOD_STATUSES;
}) =>
  ({
    id: 's1',
    name: 'Netflix',
    accountId,
    categoryId: null,
    expectedAmount: 15,
    expectedCurrencyCode: 'USD',
    transactionType: TRANSACTION_TYPES.expense,
    currentPeriod: { id: 'p1', dueDate, nominalDueDate: null, status },
  }) as SubscriptionListItem;

const getTransactionName = ({ transaction }: { transaction: TransactionModel }) => transaction.note || 'Other';

describe('buildMonthGridDays', () => {
  it('pads the month to whole weeks starting on the given weekday', () => {
    // February 2027 starts on a Monday and has 28 days.
    const mondayStart = buildMonthGridDays({ month: new Date(2027, 1, 10), weekStartsOn: 1 });
    expect(mondayStart).toHaveLength(28);
    expect(key({ date: mondayStart[0]! })).toBe('2027-02-01');

    const sundayStart = buildMonthGridDays({ month: new Date(2027, 1, 10), weekStartsOn: 0 });
    expect(sundayStart).toHaveLength(35);
    expect(key({ date: sundayStart[0]! })).toBe('2027-01-31');
    expect(key({ date: sundayStart.at(-1)! })).toBe('2027-03-06');
  });
});

describe('isOccurrenceActionable', () => {
  const period = ({ dueDate }: { dueDate: string }) => subscription({ dueDate }).currentPeriod;

  it('matches only the occurrence due on the open period', () => {
    const due = key({ date: addDays(today, 3) });
    expect(isOccurrenceActionable({ occurrence: { dueDate: due }, currentPeriod: period({ dueDate: due }) })).toBe(
      true,
    );
    // A later occurrence of the same subscription belongs to another period.
    expect(
      isOccurrenceActionable({
        occurrence: { dueDate: key({ date: addDays(today, 33) }) },
        currentPeriod: period({ dueDate: due }),
      }),
    ).toBe(false);

    expect(isOccurrenceActionable({ occurrence: { dueDate: due }, currentPeriod: null })).toBe(false);
    const pastDue = key({ date: subDays(today, 2) });
    expect(
      isOccurrenceActionable({
        occurrence: { dueDate: pastDue },
        currentPeriod: subscription({ dueDate: pastDue, status: SUBSCRIPTION_PERIOD_STATUSES.overdue }).currentPeriod,
      }),
    ).toBe(true);
    expect(
      isOccurrenceActionable({
        occurrence: { dueDate: due },
        currentPeriod: { ...period({ dueDate: due })!, status: SUBSCRIPTION_PERIOD_STATUSES.paid },
      }),
    ).toBe(false);
  });
});

describe('buildCalendarItems', () => {
  it('places posted, planned, overdue and expired plans and recurring occurrences', () => {
    const overduePlan = tx({ id: 'overdue', isPlanned: true, time: subDays(today, 2) });
    const expiredPlan = tx({ id: 'expired', isPlanned: true, time: subDays(today, 30) });
    const futurePlan = tx({ id: 'future', isPlanned: true, time: addDays(today, 2), note: 'Rent' });
    const posted = tx({ id: 'posted', transactionType: TRANSACTION_TYPES.income, amount: 100 });
    const nextDue = key({ date: addDays(today, 5) });

    const items = buildCalendarItems({
      transactions: [posted, overduePlan, expiredPlan, futurePlan],
      overduePlans: [overduePlan],
      occurrences: [
        occurrence({ date: nextDue }),
        occurrence({ date: key({ date: addDays(today, 35) }) }),
        occurrence({ subscriptionId: 's2', accountId: 'other', date: nextDue }),
      ],
      subscriptionsById: { s1: subscription({ dueDate: nextDue }) },
      todayKey,
      scopeAccountIds: [A1],
      includeAccountless: false,
      getTransactionName,
    });

    const byKey = Object.fromEntries(items.map((item) => [item.key, item]));
    expect(items).toHaveLength(6);

    expect(byKey['tx-posted']).toMatchObject({ kind: 'posted', dayKey: todayKey, amount: 100, overdueSince: null });
    expect(byKey['tx-overdue']).toMatchObject({
      kind: 'planned',
      dayKey: todayKey,
      amount: -10,
      overdueSince: key({ date: subDays(today, 2) }),
    });
    expect(byKey['tx-expired']).toMatchObject({ dayKey: key({ date: subDays(today, 30) }), overdueSince: null });
    expect(byKey['tx-future']).toMatchObject({ name: 'Rent', dayKey: key({ date: addDays(today, 2) }) });

    expect(byKey[`recurring-s1-${nextDue}`]).toMatchObject({ periodId: 'p1', amount: -15, overdueSince: null });
    expect(byKey[`recurring-s1-${key({ date: addDays(today, 35) })}`]).toMatchObject({ periodId: null });
  });

  it('places a loan payment as its own kind without actions, only when no account is picked', () => {
    const build = ({ includeAccountless }: { includeAccountless: boolean }) =>
      buildCalendarItems({
        transactions: [],
        overduePlans: [],
        occurrences: [
          occurrence({
            subscriptionId: null,
            loanId: 'l1',
            name: 'Mortgage',
            accountId: null,
            refPrincipal: 10,
            spending: { amount: 15, refAmount: 15 },
          }),
        ],
        subscriptionsById: {},
        todayKey,
        scopeAccountIds: [A1],
        includeAccountless,
        getTransactionName,
      });

    expect(build({ includeAccountless: false })).toEqual([]);
    const [item] = build({ includeAccountless: true });
    expect(item).toMatchObject({ kind: 'loan', key: `loan-l1-${todayKey}`, loanId: 'l1', amount: -15 });
    expect(getItemActions({ item: item! })).toEqual({ canMarkPaid: false, canSkip: false, canLink: false });
  });

  it('flags the occurrence folded into today as overdue and keeps account-less ones only for all accounts', () => {
    const overdueDue = key({ date: subDays(today, 3) });
    const params = {
      transactions: [],
      overduePlans: [],
      occurrences: [
        occurrence({ date: todayKey, dueDate: overdueDue, accountId: null }),
        // The next payment falls due today too, next to the overdue one moved there.
        occurrence({ date: todayKey, dueDate: todayKey, accountId: null }),
      ],
      subscriptionsById: {
        s1: subscription({ dueDate: overdueDue, accountId: null, status: SUBSCRIPTION_PERIOD_STATUSES.overdue }),
      },
      todayKey,
      scopeAccountIds: [A1],
      getTransactionName,
    };

    expect(buildCalendarItems({ ...params, includeAccountless: false })).toHaveLength(0);
    expect(buildCalendarItems({ ...params, includeAccountless: true })).toEqual([
      expect.objectContaining({
        key: `recurring-s1-${overdueDue}`,
        dayKey: todayKey,
        periodId: 'p1',
        overdueSince: overdueDue,
      }),
      expect.objectContaining({
        key: `recurring-s1-${todayKey}`,
        dayKey: todayKey,
        periodId: null,
        overdueSince: null,
      }),
    ]);
  });

  it('shows a transfer with both legs in scope once, as its outgoing leg', () => {
    const transfer = { transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer, transferId: 't1' };
    const items = buildCalendarItems({
      transactions: [
        tx({ id: 'in', ...transfer, transactionType: TRANSACTION_TYPES.income, accountId: 'a2' }),
        tx({ id: 'out', ...transfer }),
        tx({
          id: 'lone-in',
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          transferId: 't2',
          transactionType: TRANSACTION_TYPES.income,
        }),
      ],
      overduePlans: [],
      occurrences: [],
      subscriptionsById: {},
      todayKey,
      scopeAccountIds: [],
      includeAccountless: false,
      getTransactionName,
    });

    expect(items.map((item) => item.key)).toEqual(['tx-out', 'tx-lone-in']);
  });
});

describe('buildOverdueSubscriptionItems', () => {
  const overdueDue = key({ date: subDays(today, 1) });
  const overdue = subscription({ dueDate: overdueDue, status: SUBSCRIPTION_PERIOD_STATUSES.overdue });
  const uncovered = [occurrence({ date: todayKey, dueDate: overdueDue })];
  const params = { todayKey, scopeAccountIds: [A1], includeAccountless: false };

  it('lists open periods due before today within scope', () => {
    const dueToday = { ...subscription({ dueDate: todayKey }), id: 's2' } as SubscriptionListItem;

    expect(
      buildOverdueSubscriptionItems({
        ...params,
        subscriptions: [overdue, dueToday],
        todayOccurrences: [...uncovered, occurrence({ subscriptionId: 's2' })],
      }),
    ).toEqual([
      expect.objectContaining({
        key: `recurring-s1-${overdueDue}`,
        subscriptionId: 's1',
        periodId: 'p1',
        dayKey: todayKey,
        amount: -15,
      }),
    ]);
    expect(
      buildOverdueSubscriptionItems({
        ...params,
        subscriptions: [overdue],
        todayOccurrences: uncovered,
        scopeAccountIds: ['x' as RecordId],
        includeAccountless: true,
      }),
    ).toEqual([]);
  });

  it('leaves out a period a pending plan covers or whose occurrences are unknown, unless it has no expected amount', () => {
    expect(buildOverdueSubscriptionItems({ ...params, subscriptions: [overdue], todayOccurrences: uncovered })).toEqual(
      [expect.objectContaining({ periodId: 'p1' })],
    );

    const coveredOnly = [
      occurrence({ date: todayKey, dueDate: todayKey }),
      occurrence({ subscriptionId: 's2', date: todayKey, dueDate: overdueDue }),
    ];
    expect(
      buildOverdueSubscriptionItems({ ...params, subscriptions: [overdue], todayOccurrences: coveredOnly }),
    ).toEqual([]);
    expect(buildOverdueSubscriptionItems({ ...params, subscriptions: [overdue], todayOccurrences: null })).toEqual([]);

    const noAmount = { ...overdue, expectedAmount: null } as SubscriptionListItem;
    for (const todayOccurrences of [[], null]) {
      expect(buildOverdueSubscriptionItems({ ...params, subscriptions: [noAmount], todayOccurrences })).toEqual([
        expect.objectContaining({ periodId: 'p1', amount: null }),
      ]);
    }
  });
});

describe('groupItemsByDay', () => {
  it('orders overdue first, then planned and recurring, then posted', () => {
    const items = buildCalendarItems({
      transactions: [tx({ id: 'posted' }), tx({ id: 'plan', isPlanned: true, time: today })],
      overduePlans: [tx({ id: 'overdue', isPlanned: true, time: subDays(today, 1) })],
      occurrences: [],
      subscriptionsById: {},
      todayKey,
      scopeAccountIds: [],
      includeAccountless: true,
      getTransactionName,
    });

    expect(
      groupItemsByDay({ items })
        .get(todayKey)!
        .map((item) => item.key),
    ).toEqual(['tx-overdue', 'tx-plan', 'tx-posted']);
  });
});

describe('isNegativeBalanceAlarming', () => {
  it('requires every account to be a low-balance category', () => {
    expect(isNegativeBalanceAlarming({ accounts: [] })).toBe(false);
    expect(
      isNegativeBalanceAlarming({
        accounts: [
          { accountCategory: ACCOUNT_CATEGORIES.general, creditLimit: 0 },
          { accountCategory: ACCOUNT_CATEGORIES.saving, creditLimit: 0 },
        ],
      }),
    ).toBe(true);
    for (const exempt of [
      { accountCategory: ACCOUNT_CATEGORIES.creditCard, creditLimit: 0 },
      { accountCategory: ACCOUNT_CATEGORIES.general, creditLimit: 500 },
    ]) {
      expect(
        isNegativeBalanceAlarming({
          accounts: [{ accountCategory: ACCOUNT_CATEGORIES.general, creditLimit: 0 }, exempt],
        }),
      ).toBe(false);
    }
  });
});

describe('getItemActions', () => {
  it('offers mark as paid for plans and every action for an open recurring period only', () => {
    const [posted, plan] = buildCalendarItems({
      transactions: [tx({ id: 'posted' }), tx({ id: 'plan', isPlanned: true })],
      overduePlans: [],
      occurrences: [],
      subscriptionsById: {},
      todayKey,
      scopeAccountIds: [],
      includeAccountless: false,
      getTransactionName,
    });
    const [openRecurring, laterRecurring] = buildCalendarItems({
      transactions: [],
      overduePlans: [],
      occurrences: [occurrence({ date: todayKey }), occurrence({ date: key({ date: addDays(today, 30) }) })],
      subscriptionsById: { s1: subscription({ dueDate: todayKey }) },
      todayKey,
      scopeAccountIds: [A1],
      includeAccountless: false,
      getTransactionName,
    });

    const none = { canMarkPaid: false, canSkip: false, canLink: false };
    expect(getItemActions({ item: posted! })).toEqual(none);
    expect(getItemActions({ item: plan! })).toEqual({ canMarkPaid: true, canSkip: false, canLink: false });
    expect(getItemActions({ item: openRecurring! })).toEqual({ canMarkPaid: true, canSkip: true, canLink: true });
    expect(getItemActions({ item: laterRecurring! })).toEqual(none);
  });
});

describe('amountIn', () => {
  const item = { amount: -100, currencyCode: 'EUR', refAmount: -110 };

  it('uses the own amount in its currency, the base amount in the base currency, and nothing otherwise', () => {
    expect(amountIn({ item, currencyCode: 'EUR', baseCurrencyCode: 'USD' })).toBe(-100);
    expect(amountIn({ item, currencyCode: 'USD', baseCurrencyCode: 'USD' })).toBe(-110);
    expect(amountIn({ item, currencyCode: 'GBP', baseCurrencyCode: 'USD' })).toBeNull();
  });
});

describe('buildPeriodSummary', () => {
  it('totals posted income and expenses and still-planned items of the period, without internal transfers or balance corrections', () => {
    const items = buildCalendarItems({
      transactions: [
        tx({
          id: 'salary',
          time: new Date(2026, 11, 1),
          transactionType: TRANSACTION_TYPES.income,
          amount: 3000,
          refAmount: 3000,
        }),
        tx({ id: 'rent', time: new Date(2026, 11, 2), amount: 1000, refAmount: 1000 }),
        tx({ id: 'eur', time: new Date(2026, 11, 3), amount: 50, refAmount: 55, currencyCode: 'EUR' }),
        tx({
          id: 'transfer',
          time: new Date(2026, 11, 4),
          amount: 500,
          refAmount: 500,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
        }),
        tx({
          id: 'wallet-out',
          time: new Date(2026, 11, 5),
          amount: 200,
          refAmount: 200,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
        }),
        tx({
          id: 'correction',
          time: new Date(2026, 11, 6),
          amount: 900,
          refAmount: 900,
          transactionType: TRANSACTION_TYPES.income,
          transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet,
          isBalanceAdjustment: true,
        }),
        tx({ id: 'november', time: new Date(2026, 10, 30), amount: 70, refAmount: 70 }),
        tx({ id: 'plan', time: addDays(today, 400), isPlanned: true, amount: 40, refAmount: 40 }),
        tx({
          id: 'planned-income',
          time: new Date(2026, 11, 25),
          isPlanned: true,
          transactionType: TRANSACTION_TYPES.income,
          amount: 200,
          refAmount: 200,
        }),
      ],
      overduePlans: [],
      occurrences: [occurrence({ date: '2026-12-28', amount: 15, refAmount: 15 })],
      subscriptionsById: {},
      todayKey: '2026-12-21',
      scopeAccountIds: [A1],
      includeAccountless: true,
      getTransactionName,
    });

    const summarize = ({ fromKey, toKey }: { fromKey: string; toKey: string }) =>
      buildPeriodSummary({
        items,
        fromKey,
        toKey,
        todayKey: '2026-12-21',
        currencyCode: 'USD',
        baseCurrencyCode: 'USD',
      });
    expect(summarize({ fromKey: '2026-12-01', toKey: '2026-12-31' })).toEqual({
      income: 3000,
      expense: 1255,
      net: 1745,
      planned: 185,
    });
    expect(summarize({ fromKey: '2026-11-30', toKey: '2026-12-02' })).toEqual({
      income: 3000,
      expense: 1070,
      net: 1930,
      planned: 0,
    });
    expect(summarize({ fromKey: '2026-12-22', toKey: '2026-12-28' })).toEqual({
      income: 0,
      expense: 0,
      net: 0,
      planned: 185,
    });

    const dayItems = items.filter((item) => ['tx-transfer', 'tx-correction', 'tx-rent'].includes(item.key));
    expect(sumItems({ items: dayItems, currencyCode: 'USD', baseCurrencyCode: 'USD' })).toBe(-1000);
  });

  it('counts loan payments the way stats do, before and after they are recorded', () => {
    const loanPayment = ({ id, ...rest }: { id: string; [key: string]: unknown }) =>
      tx({
        id,
        transferId: id,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        amount: 600,
        refAmount: 600,
        ...rest,
      });
    const projected = ({ loanId, ...rest }: { loanId: string; [key: string]: unknown }) =>
      occurrence({ subscriptionId: null, accountId: null, loanId, amount: 600, refAmount: 600, ...rest });
    const items = buildCalendarItems({
      transactions: [
        loanPayment({ id: 'whole' }),
        loanPayment({ id: 'interest', currencyCode: 'EUR', refAmount: 660, spending: { amount: 10, refAmount: 11 } }),
        loanPayment({ id: 'all-principal', spending: { amount: 0, refAmount: 0 } }),
        loanPayment({ id: 'excluded', excludeFromStats: true }),
        loanPayment({ id: 'loan-side', transactionType: TRANSACTION_TYPES.income }),
      ],
      overduePlans: [],
      occurrences: [
        projected({ loanId: 'l1', spending: { amount: 600, refAmount: 600 } }),
        projected({ loanId: 'l2', currencyCode: 'EUR', refAmount: 660, spending: { amount: 5, refAmount: 6 } }),
      ],
      subscriptionsById: {},
      todayKey,
      scopeAccountIds: [A1],
      includeAccountless: true,
      getTransactionName,
    });

    const totals = ({ currencyCode }: { currencyCode: string }) => ({
      ...buildPeriodSummary({
        items,
        fromKey: todayKey,
        toKey: todayKey,
        todayKey,
        currencyCode,
        baseCurrencyCode: 'USD',
      }),
      day: sumItems({ items, currencyCode, baseCurrencyCode: 'USD' }),
    });
    expect(totals({ currencyCode: 'USD' })).toEqual({ income: 0, expense: 611, net: -611, planned: -606, day: -1217 });
    expect(totals({ currencyCode: 'EUR' })).toEqual({ income: 0, expense: 10, net: -10, planned: -5, day: -15 });
    expect(items.map(({ amount }) => amount)).toEqual([-600, -600, -600, -600, 600, -600, -600]);
  });

  it('leaves out plans past their match window but keeps overdue ones, and trims float residue', () => {
    const income = { transactionType: TRANSACTION_TYPES.income };
    const plan = ({ id, time, amount }: { id: string; time: Date; amount: number }) =>
      tx({ id, time, amount, refAmount: amount, isPlanned: true });
    const items = buildCalendarItems({
      transactions: [
        tx({ id: 'in-1', ...income, amount: 0.1, refAmount: 0.1 }),
        tx({ id: 'in-2', ...income, amount: 0.2, refAmount: 0.2 }),
        tx({ id: 'out', amount: 0.3, refAmount: 0.3 }),
        plan({ id: 'expired', time: subDays(today, 30), amount: 40 }),
        plan({ id: 'overdue', time: subDays(today, 2), amount: 5 }),
        plan({ id: 'due', time: today, amount: 7 }),
      ],
      overduePlans: [],
      occurrences: [],
      subscriptionsById: {},
      todayKey,
      scopeAccountIds: [A1],
      includeAccountless: true,
      getTransactionName,
    });
    const currencies = { currencyCode: 'USD', baseCurrencyCode: 'USD' };

    expect(
      buildPeriodSummary({
        items,
        fromKey: key({ date: subDays(today, 40) }),
        toKey: todayKey,
        todayKey,
        ...currencies,
      }),
    ).toEqual({ income: 0.3, expense: 0.3, net: 0, planned: -12 });
    expect(sumItems({ items: items.filter((item) => item.kind === 'posted'), ...currencies })).toBe(0);
  });
});
