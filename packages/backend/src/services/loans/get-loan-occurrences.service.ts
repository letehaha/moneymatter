import { addRecurrenceStep, scheduledDates } from '@bt/shared/subscriptions/recurrence';
import {
  ACCOUNT_STATUSES,
  type RecordId,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { getCurrencyDecimals } from '@common/lib/currency-precision';
import { loanPaymentSteps } from '@common/loans/projection';
import { Money } from '@common/types/money';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import Accounts from '@models/accounts.model';
import LoanDetails from '@models/loan-details.model';
import Tags from '@models/tags.model';
import { findTransactions } from '@models/transactions-query';
import { addUtcDays, utcInstant } from '@services/budget-plans/date-ranges';
import { getOwnedUserDefaultCategoryId } from '@services/categories/owned-category';
import { matchToleranceDays, pickNearestOpenPeriod } from '@services/subscriptions/period-match-window';
import type { RecurringOccurrence } from '@services/subscriptions/recurring-occurrences';
import { Op } from 'sequelize';

import { loanPaymentLegsPolicy } from './count-loan-payments.service';

const MONTHLY = { frequency: SUBSCRIPTION_FREQUENCIES.monthly } as const;
const TOLERANCE_DAYS = matchToleranceDays(MONTHLY);

/** `accountId` is always null: a loan doesn't store which account pays it. */
interface LoanOccurrence extends Omit<RecurringOccurrence, 'subscriptionId'> {
  subscriptionId: null;
  /** The loan's account id. */
  loanId: RecordId;
  /** The part of `amount` that repays the debt; the rest is interest. */
  principal: Money;
  countPrincipalAsSpending: boolean;
}

/** Due dates from last month's on, a day past a month's end falling on its last day. Infinite. */
const dueDatesFromLastMonth = ({ dayOfMonth, today }: { dayOfMonth: number; today: string }) =>
  scheduledDates({
    rule: { ...MONTHLY, anchorDay: dayOfMonth },
    origin: toUtcDateString(
      addRecurrenceStep({
        date: utcInstant({ date: today }),
        step: { unit: SUBSCRIPTION_INTERVAL_UNITS.month, count: -1 },
        anchorDay: dayOfMonth,
      }),
    ),
  });

/** Local days of the payments recorded lately enough to cover a due date from today on, per loan account. */
const recentPaymentDays = async ({
  userId,
  accountIds,
  today,
  timezone,
}: {
  userId: number;
  accountIds: RecordId[];
  today: string;
  timezone: string;
}) => {
  const legs = await findTransactions({
    ...loanPaymentLegsPolicy({ userId }),
    where: {
      accountId: { [Op.in]: accountIds },
      transactionType: TRANSACTION_TYPES.income,
      // A day of padding covers any zone offset.
      time: { [Op.gte]: utcInstant({ date: addUtcDays({ date: today, days: -TOLERANCE_DAYS - 1 }) }) },
    },
    attributes: ['accountId', 'time'],
  });
  const days = new Map<RecordId, string[]>();
  for (const { accountId, time } of legs) {
    days.set(accountId, [...(days.get(accountId) ?? []), toZonedDateString({ date: time, timezone })]);
  }
  return days;
};

/**
 * Projected payments of the user's active loans that have a payment day and a planned payment or
 * fixed principal, on days in `[from, to]` from today on, until each loan is repaid. A recorded
 * payment covers its nearest due date. A due date that passed without one is dropped, because
 * nothing tells a missed payment from one the user never records.
 */
export const getLoanOccurrences = async ({
  userId,
  from,
  to,
  timezone,
}: {
  userId: number;
  from?: string;
  to: string;
  timezone: string;
}): Promise<LoanOccurrence[]> => {
  const today = toZonedDateString({ date: new Date(), timezone });
  if (to < today) return [];

  const loans = await LoanDetails.findAll({
    where: {
      userId,
      paymentDayOfMonth: { [Op.ne]: null },
      [Op.or]: [{ plannedPayment: { [Op.ne]: null } }, { fixedPrincipal: { [Op.ne]: null } }],
    },
    include: [
      { model: Accounts, as: 'account', where: { status: ACCOUNT_STATUSES.active } },
      { model: Tags, as: 'paymentTags', attributes: ['id'], through: { attributes: [] } },
    ],
  });
  if (!loans.length) return [];

  const [paymentDays, userDefaultCategoryId] = await Promise.all([
    recentPaymentDays({ userId, accountIds: loans.map(({ accountId }) => accountId), today, timezone }),
    getOwnedUserDefaultCategoryId({ userId }),
  ]);

  const perLoan = await Promise.all(
    loans.map(async (loan) => {
      const { account, accountId } = loan;
      const decimals = await getCurrencyDecimals({ userId: account.userId, code: account.currencyCode });
      const steps = loanPaymentSteps({
        balanceMinorUnits: -account.currentBalance.toMinorUnits({ decimals }),
        plannedPaymentMinorUnits: loan.plannedPayment?.toMinorUnits({ decimals }) ?? null,
        fixedPrincipalMinorUnits: loan.fixedPrincipal?.toMinorUnits({ decimals }) ?? null,
        interestRate: loan.interestRate,
      });

      const periods: { dueDate: string }[] = [];
      // A payment can cover a due date up to the tolerance past its own day, so look past `to`.
      const until = addUtcDays({ date: to, days: TOLERANCE_DAYS });
      for (const { dueDate } of dueDatesFromLastMonth({ dayOfMonth: loan.paymentDayOfMonth!, today })) {
        if (dueDate > until) break;
        periods.push({ dueDate });
      }
      const covered = new Set(
        (paymentDays.get(accountId) ?? []).map(
          (day) => pickNearestOpenPeriod({ ...MONTHLY, periods, transactionTime: utcInstant({ date: day }) })?.dueDate,
        ),
      );

      const occurrences: LoanOccurrence[] = [];
      for (const { dueDate } of periods) {
        if (dueDate < today || dueDate <= loan.startDate || dueDate > to || covered.has(dueDate)) continue;
        const step = steps.next();
        if (step.done) break;
        if (from && dueDate < from) continue;
        occurrences.push({
          subscriptionId: null,
          loanId: accountId,
          name: account.name,
          date: dueDate,
          dueDate,
          transactionType: TRANSACTION_TYPES.expense,
          accountId: null,
          categoryId: loan.defaultCategoryId ?? userDefaultCategoryId,
          payeeId: null,
          tagIds: (loan.paymentTags ?? []).map(({ id }) => id),
          amount: Money.fromMinorUnits({ value: step.value.paymentMinorUnits, decimals }),
          principal: Money.fromMinorUnits({ value: step.value.principalMinorUnits, decimals }),
          countPrincipalAsSpending: loan.countPrincipalAsSpending,
          currencyCode: account.currencyCode,
        });
      }
      return occurrences;
    }),
  );
  return perLoan.flat();
};

/** The principal's share of a converted payment, at the scale `refAmount` is rounded to. */
export const loanRefPrincipal = ({
  occurrence: { refAmount, principal, amount },
  decimals,
}: {
  occurrence: Pick<LoanOccurrence, 'principal' | 'amount'> & { refAmount: Money };
  /** Decimals of the currency `refAmount` is in. */
  decimals: number;
}): Money => refAmount.multiply(principal.toNumber()).divide(amount.toNumber()).roundHalfEven(decimals);

/** What stats count of a converted payment: all of it, or only the interest. */
export const loanSpending = ({
  occurrence,
  decimals,
}: {
  occurrence: Pick<LoanOccurrence, 'principal' | 'amount' | 'countPrincipalAsSpending'> & { refAmount: Money };
  /** Decimals of the currency `refAmount` is in. */
  decimals: number;
}): { amount: Money; refAmount: Money } => {
  const { amount, refAmount, principal, countPrincipalAsSpending } = occurrence;
  if (countPrincipalAsSpending) return { amount, refAmount };
  return {
    amount: amount.subtract(principal),
    refAmount: refAmount.subtract(loanRefPrincipal({ occurrence, decimals })),
  };
};
