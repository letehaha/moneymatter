import type { LoanApi } from '@/api/loans';
import { sortSubscriptions } from '@bt/shared/subscriptions/sort';
import { ACCOUNT_STATUSES, type LoanOccurrence } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { SUBSCRIPTION_GROUP_KEYS, groupSubscriptions } from './group-subscriptions';
import { type RecurringRow, buildLoanRows, isLoanRow, summarizeLoans } from './recurring-rows';
import { buildSubscription } from './subscription-fixtures';
import { SUBSCRIPTION_SORT_KEYS } from './utils';

const loan = ({
  id,
  isPaidOff = false,
  ...details
}: {
  id: string;
  isPaidOff?: boolean;
  plannedPayment?: number | null;
  fixedPrincipal?: number | null;
  paymentDayOfMonth?: number | null;
}) =>
  ({
    id,
    name: id,
    status: ACCOUNT_STATUSES.active,
    projection: { isPaidOff },
    loanDetails: {
      plannedPayment: 100,
      fixedPrincipal: null,
      paymentDayOfMonth: 1,
      defaultCategoryId: 'loan-category',
      createdAt: '2025-01-01T00:00:00.000Z',
      ...details,
    },
  }) as unknown as LoanApi;

const payment = ({ loanId, date, refAmount }: { loanId: string; date: string; refAmount: number }) =>
  ({
    loanId,
    date,
    refAmount,
    amount: refAmount * 2,
    currencyCode: 'EUR',
    categoryId: 'payment-category',
  }) as unknown as LoanOccurrence;

const payments = [
  payment({ loanId: 'mortgage', date: '2025-06-18', refAmount: 500 }),
  payment({ loanId: 'car', date: '2025-07-05', refAmount: 100.5 }),
  payment({ loanId: 'mortgage', date: '2025-07-18', refAmount: 480 }),
];

describe('buildLoanRows', () => {
  it('gives each unpaid loan its next payment, and names what the others lack', () => {
    const rows = buildLoanRows({
      loans: [
        loan({ id: 'mortgage' }),
        loan({ id: 'paid-off', isPaidOff: true }),
        loan({ id: 'no-plan', plannedPayment: null }),
        loan({ id: 'zero-plan', plannedPayment: 0 }),
        loan({ id: 'fixed', plannedPayment: null, fixedPrincipal: 50 }),
        loan({ id: 'no-day', paymentDayOfMonth: null }),
      ],
      payments,
    });

    expect(rows.map(({ id, missing }) => [id, missing])).toEqual([
      ['mortgage', null],
      ['no-plan', 'plannedPayment'],
      ['zero-plan', 'plannedPayment'],
      ['fixed', null],
      ['no-day', 'paymentDay'],
    ]);
    expect(rows[0]).toMatchObject({
      nextDueDate: '2025-06-18',
      expectedAmount: 1000,
      expectedCurrencyCode: 'EUR',
      categoryId: 'payment-category',
    });
    expect(rows[1]).toMatchObject({ nextDueDate: null, expectedAmount: null, categoryId: 'loan-category' });
  });

  it('sorts and groups together with recurring payments', () => {
    const items: RecurringRow[] = [
      buildSubscription({ name: 'Rent', nextDueDate: '2025-06-20' }),
      ...buildLoanRows({ loans: [loan({ id: 'mortgage' }), loan({ id: 'no-plan', plannedPayment: null })], payments }),
    ];
    const sortBy = SUBSCRIPTION_SORT_KEYS.dueDate;
    const groups = groupSubscriptions({
      subscriptions: sortSubscriptions({ items, sortBy }),
      sortBy,
      now: new Date(2025, 5, 15),
    });

    expect(groups.map(({ key, items: rows }) => [key, rows.map((row) => [row.name, isLoanRow(row)])])).toEqual([
      [
        SUBSCRIPTION_GROUP_KEYS.dueSoon,
        [
          ['mortgage', true],
          ['Rent', false],
        ],
      ],
      [SUBSCRIPTION_GROUP_KEYS.noSchedule, [['no-plan', true]]],
    ]);
  });
});

describe('summarizeLoans', () => {
  it('counts one payment per loan', () => {
    expect(summarizeLoans({ payments, averageMonthlyIncome: 4000 })).toEqual({
      estimatedMonthlyCost: 600.5,
      projectedYearlyCost: 7206,
      expectedMonthlyIncome: 0,
      activeCount: { expense: 2, income: 0 },
      percentOfIncome: 15,
    });
  });

  it('has no share of income without income', () => {
    expect(summarizeLoans({ payments, averageMonthlyIncome: 0 }).percentOfIncome).toBeNull();
  });
});
