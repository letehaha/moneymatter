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
    const upcoming = { ...subscription({ dueDate: todayKey }), id: 's2' } as SubscriptionListItem;

    expect(
      buildOverdueSubscriptionItems({ ...params, subscriptions: [overdue, upcoming], todayOccurrences: uncovered }),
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

    const coveredOnly = [occurrence({ date: todayKey, dueDate: todayKey })];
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
        accounts: [{ accountCategory: ACCOUNT_CATEGORIES.general }, { accountCategory: ACCOUNT_CATEGORIES.saving }],
      }),
    ).toBe(true);
    expect(
      isNegativeBalanceAlarming({
        accounts: [{ accountCategory: ACCOUNT_CATEGORIES.general }, { accountCategory: ACCOUNT_CATEGORIES.creditCard }],
      }),
    ).toBe(false);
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
  it('totals posted income and expenses and still-planned items of the period, without internal transfers', () => {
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
      buildPeriodSummary({ items, fromKey, toKey, currencyCode: 'USD', baseCurrencyCode: 'USD' });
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

    const transferAndRent = items.filter((item) => item.key === 'tx-transfer' || item.key === 'tx-rent');
    expect(sumItems({ items: transferAndRent, currencyCode: 'USD', baseCurrencyCode: 'USD' })).toBe(-1000);
  });
});
