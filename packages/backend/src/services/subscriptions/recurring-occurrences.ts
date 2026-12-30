import {
  MAX_SUBSCRIPTION_OCCURRENCES_RANGE_DAYS,
  PLANNED_MATCH_WINDOW_DAYS,
  SUBSCRIPTION_LINK_STATUS,
  SUBSCRIPTION_PERIOD_STATUSES,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import type { RecordId, RecurringOccurrence as RecurringOccurrenceResponse } from '@bt/shared/types';
import { getBaseCurrencyPrecision, getConversionDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { ExchangeRateUnavailableError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import SubscriptionPeriods from '@models/subscription-periods.model';
import SubscriptionTransactions from '@models/subscription-transactions.model';
import Subscriptions from '@models/subscriptions.model';
import Tags from '@models/tags.model';
import { findTransactions } from '@models/transactions-query';
import { addUtcDays, utcInstant } from '@services/budget-plans/date-ranges';
import { calculateRefAmountFromParams } from '@services/calculate-ref-amount.service';
import { getLoanOccurrences, loanRefPrincipal, loanSpending } from '@services/loans/get-loan-occurrences.service';
import { getExchangeRate } from '@services/user-exchange-rate';
import { subDays } from 'date-fns';
import { Op } from 'sequelize';

import { paymentOccurrencesInRange, scheduleInclude } from './get-upcoming-payments';
import { matchToleranceDays, pickNearestOpenPeriod } from './period-match-window';
import { periodNominalDate, scheduleRuleOf } from './schedule-rule';

export interface RecurringOccurrence {
  subscriptionId: RecordId;
  name: string;
  /** `yyyy-MM-dd`, a calendar day in the user's timezone. */
  date: string;
  /** The schedule's day for this payment: `date`, unless an overdue one moved to today. */
  dueDate: string;
  transactionType: TRANSACTION_TYPES;
  accountId: RecordId | null;
  categoryId: RecordId | null;
  payeeId: RecordId | null;
  tagIds: string[];
  /** Positive, in `currencyCode`. */
  amount: Money;
  currencyCode: string;
}

const EARLIEST_DAY = '1900-01-01';

type ClosedPeriod = Pick<SubscriptionPeriods, 'subscriptionId' | 'dueDate' | 'nominalDueDate' | 'transactionId'>;

/** Paid and skipped periods per subscription. */
const loadClosedPeriods = async ({ subscriptions }: { subscriptions: Subscriptions[] }) => {
  const periods: ClosedPeriod[] = await SubscriptionPeriods.findAll({
    where: {
      subscriptionId: { [Op.in]: subscriptions.map((sub) => sub.id) },
      status: { [Op.in]: [SUBSCRIPTION_PERIOD_STATUSES.paid, SUBSCRIPTION_PERIOD_STATUSES.skipped] },
    },
    attributes: ['subscriptionId', 'dueDate', 'nominalDueDate', 'transactionId'],
  });
  return Map.groupBy(periods, (period) => period.subscriptionId);
};

/**
 * Drops the dates covered by a linked payment that settled no period. Each payment covers its nearest
 * date; closed periods compete too, so an extra payment for a closed one leaves the next date due.
 */
const withoutLinkedPayments = ({
  dates,
  closed,
  subscription,
}: {
  dates: string[];
  closed: ClosedPeriod[];
  subscription: Subscriptions;
}): string[] => {
  // Without a due date the next payment is already estimated from the linked ones.
  if (subscription.dueDate === null) return dates;
  const rule = scheduleRuleOf({ subscription });
  const settled = new Set(closed.map((period) => period.transactionId));
  const periods = [...closed, ...dates.map((dueDate) => ({ dueDate }))];
  const covered = new Set(
    subscription.transactions
      .filter((tx) => !settled.has(tx.id))
      .flatMap((tx) => pickNearestOpenPeriod({ ...rule, periods, transactionTime: tx.time })?.dueDate ?? []),
  );
  return dates.filter((date) => !covered.has(date));
};

/** Local days of the given pending planned rows, per subscription they are linked to. */
const linkedPlannedDays = async ({
  userId,
  subscriptions,
  plannedIds,
  timezone,
}: {
  userId: number;
  subscriptions: Subscriptions[];
  plannedIds: RecordId[];
  timezone: string;
}) => {
  const links = await SubscriptionTransactions.findAll({
    where: {
      subscriptionId: { [Op.in]: subscriptions.map((sub) => sub.id) },
      transactionId: { [Op.in]: plannedIds },
      status: SUBSCRIPTION_LINK_STATUS.active,
    },
    attributes: ['subscriptionId', 'transactionId'],
  });
  const planned = links.length
    ? await findTransactions({
        planned: 'only',
        access: { creator: userId },
        balanceAdjustments: 'exclude',
        transfers: 'exclude',
        completeness: 'all',
        where: { id: { [Op.in]: links.map((link) => link.transactionId) } },
        attributes: ['id', 'time'],
      })
    : [];
  const dayById = new Map(planned.map((tx) => [tx.id, toZonedDateString({ date: tx.time, timezone })]));

  const daysBySubscription = new Map<string, string[]>();
  for (const link of links) {
    const day = dayById.get(link.transactionId);
    if (!day) continue;
    daysBySubscription.set(link.subscriptionId, [...(daysBySubscription.get(link.subscriptionId) ?? []), day]);
  }
  return daysBySubscription;
};

/**
 * Unpaid occurrences of one subscription from today on, as `{ day, dueDate }`: an overdue
 * next payment lands on today but keeps its due date for matching against planned rows.
 */
const unpaidOccurrences = ({
  subscription,
  today,
  until,
  closed,
}: {
  subscription: Subscriptions;
  today: string;
  until: string;
  closed: ClosedPeriod[];
}) => {
  // A reverted period can be open before ones that are already closed. Moved periods match on their nominal date.
  const closedNominals = new Set(closed.map((period) => periodNominalDate({ period })));
  const dates = paymentOccurrencesInRange({ subscription, from: EARLIEST_DAY, until })
    .filter(({ nominal }) => !closedNominals.has(nominal))
    .map(({ dueDate }) => dueDate);
  const capped =
    subscription.maxOccurrences === null
      ? dates
      : dates.slice(0, Math.max(0, subscription.maxOccurrences - closed.length));

  // An overdue payment counts once, on today, so only the earliest unpaid date can be overdue.
  return withoutLinkedPayments({ dates: capped, closed, subscription }).flatMap((date, index) => {
    if (date >= today) return [{ day: date, dueDate: date }];
    if (index === 0) return [{ day: today, dueDate: date }];
    return [];
  });
};

/**
 * Each planned row covers its nearest occurrence within the subscription's match tolerance,
 * one to one, so an occurrence the user already planned is not counted twice.
 */
const withoutPlanned = <T extends { dueDate: string }>({
  occurrences,
  plannedDays,
  subscription,
}: {
  occurrences: T[];
  plannedDays: string[];
  subscription: Subscriptions;
}): T[] => {
  let left = occurrences;
  for (const day of plannedDays.toSorted()) {
    const covered = pickNearestOpenPeriod({
      periods: left,
      transactionTime: utcInstant({ date: day }),
      frequency: subscription.frequency,
      intervalUnit: subscription.intervalUnit,
      intervalCount: subscription.intervalCount,
    });
    if (covered) left = left.filter((occurrence) => occurrence !== covered);
  }
  return left;
};

/**
 * Projected payments of the user's active subscriptions with an expected amount, on days in
 * `[from, to]` (inclusive) from today on. Nothing before today: an overdue open period counts
 * once, on today. An occurrence covered by a linked real payment or one of `coveringPlannedIds` is dropped.
 */
export const getRecurringOccurrences = async ({
  userId,
  from,
  to,
  timezone,
  coveringPlannedIds = [],
}: {
  userId: number;
  from?: string;
  to: string;
  timezone: string;
  coveringPlannedIds?: RecordId[];
}): Promise<RecurringOccurrence[]> => {
  const today = toZonedDateString({ date: new Date(), timezone });
  const start = from && from > today ? from : today;
  if (to < start) return [];

  const subscriptions = await Subscriptions.findAll({
    where: { userId, isActive: true, expectedAmount: { [Op.ne]: null }, expectedCurrencyCode: { [Op.ne]: null } },
    include: [...scheduleInclude, { model: Tags, as: 'tags', attributes: ['id'], through: { attributes: [] } }],
  });
  if (!subscriptions.length) return [];

  const [closedById, plannedDaysById] = await Promise.all([
    loadClosedPeriods({ subscriptions }),
    coveringPlannedIds.length
      ? linkedPlannedDays({ userId, subscriptions, plannedIds: coveringPlannedIds, timezone })
      : new Map<string, string[]>(),
  ]);

  return subscriptions
    .flatMap((subscription) => {
      const { expectedAmount, expectedCurrencyCode } = subscription;
      if (expectedAmount === null || expectedCurrencyCode === null) return [];
      // A planned row near `to` may cover an occurrence just past it, so look that far ahead.
      const until = addUtcDays({ date: to, days: 1 + matchToleranceDays(subscription) });
      const occurrences = withoutPlanned({
        occurrences: unpaidOccurrences({
          subscription,
          today,
          until,
          closed: closedById.get(subscription.id) ?? [],
        }),
        plannedDays: plannedDaysById.get(subscription.id) ?? [],
        subscription,
      });

      return occurrences
        .filter(({ day }) => day >= start && day <= to)
        .map(
          ({ day, dueDate }): RecurringOccurrence => ({
            subscriptionId: subscription.id,
            name: subscription.name,
            date: day,
            dueDate,
            transactionType: subscription.transactionType,
            accountId: subscription.accountId,
            categoryId: subscription.categoryId,
            payeeId: subscription.payeeId,
            tagIds: (subscription.tags ?? []).map((tag) => tag.id),
            amount: expectedAmount,
            currencyCode: expectedCurrencyCode,
          }),
        );
    })
    .toSorted((a, b) => a.date.localeCompare(b.date) || a.subscriptionId.localeCompare(b.subscriptionId));
};

/**
 * Converts amounts of `currencyCode` to `quoteCode` (the base currency when omitted) at `date`'s
 * rate; `null`, with a warning, when there is no rate.
 */
const amountConverter = async ({
  userId,
  currencyCode,
  quoteCode,
  date,
  payerIds,
}: {
  userId: number;
  currencyCode: string;
  quoteCode?: string;
  date: string;
  /** Subscriptions and loans the amounts belong to, for the warning. */
  payerIds: RecordId[];
}): Promise<((params: { amount: Money }) => Money) | null> => {
  const toCode = quoteCode ?? (await getBaseCurrencyPrecision({ userId })).code;
  if (currencyCode === toCode) return ({ amount }) => amount;
  try {
    const [{ rate }, decimals] = await Promise.all([
      getExchangeRate({ userId, date: new Date(date), baseCode: currencyCode, quoteCode: toCode }),
      getConversionDecimals({ userId, definitionOwnerUserId: userId, baseCode: currencyCode, quoteCode: toCode }),
    ]);
    return ({ amount }) => calculateRefAmountFromParams({ amount, rate, ...decimals });
  } catch (e) {
    if (!(e instanceof ExchangeRateUnavailableError)) throw e;
    logger.warn('[Subscriptions] Recurring amount skipped: no exchange rate', {
      userId,
      payerIds,
      fromCurrencyCode: currencyCode,
      toCurrencyCode: toCode,
    });
    return null;
  }
};

/** `amount` in `quoteCode` at `date`; `null`, with a warning, when no rate converts it. */
export const convertSubscriptionAmount = async ({
  amount,
  subscriptionId,
  ...params
}: {
  userId: number;
  subscriptionId: RecordId;
  amount: Money;
  currencyCode: string;
  quoteCode: string;
  date: string;
}): Promise<Money | null> => (await amountConverter({ ...params, payerIds: [subscriptionId] }))?.({ amount }) ?? null;

/**
 * Each occurrence's amount in `quoteCode` (the base currency when omitted), converted at today's
 * rate. An occurrence whose currency has no rate is dropped.
 */
export const convertOccurrences = async <
  T extends { amount: Money; currencyCode: string } & (
    | { subscriptionId: RecordId }
    | { subscriptionId: null; loanId: RecordId }
  ),
>({
  userId,
  occurrences,
  timezone,
  quoteCode,
}: {
  userId: number;
  occurrences: T[];
  timezone: string;
  quoteCode?: string;
}): Promise<(T & { refAmount: Money })[]> => {
  const today = toZonedDateString({ date: new Date(), timezone });
  const currencyCodes = [...new Set(occurrences.map(({ currencyCode }) => currencyCode))];
  const converters = new Map(
    await Promise.all(
      currencyCodes.map(async (currencyCode) => {
        const payerIds = occurrences
          .filter((occurrence) => occurrence.currencyCode === currencyCode)
          .map((occurrence) => (occurrence.subscriptionId === null ? occurrence.loanId : occurrence.subscriptionId));
        return [
          currencyCode,
          await amountConverter({ userId, currencyCode, quoteCode, date: today, payerIds: [...new Set(payerIds)] }),
        ] as const;
      }),
    ),
  );

  return occurrences.flatMap((occurrence) => {
    const convert = converters.get(occurrence.currencyCode);
    return convert ? [{ ...occurrence, refAmount: convert({ amount: occurrence.amount }) }] : [];
  });
};

/** Every pending planned row of the user, past-dated ones included unless `ignoreExpired` drops those past their match window. */
export const findPendingPlannedIds = async ({
  userId,
  ignoreExpired = false,
}: {
  userId: number;
  ignoreExpired?: boolean;
}): Promise<RecordId[]> =>
  (
    await findTransactions({
      planned: 'only',
      access: { creator: userId },
      balanceAdjustments: 'exclude',
      transfers: 'exclude',
      completeness: 'all',
      ...(ignoreExpired && { where: { time: { [Op.gte]: subDays(new Date(), PLANNED_MATCH_WINDOW_DAYS) } } }),
      attributes: ['id'],
    })
  ).map((tx) => tx.id);

export const getSubscriptionOccurrences = async ({
  userId,
  from,
  to,
  timezone,
  excludePlanned = false,
  ignoreExpiredPlans = false,
  includeLoans = false,
}: {
  userId: number;
  from: string;
  to: string;
  timezone: string;
  excludePlanned?: boolean;
  /** A plan past its match window no longer stands in for the payment it is linked to. */
  ignoreExpiredPlans?: boolean;
  /** Opt-in: a client that doesn't ask for them reads every row as a subscription. */
  includeLoans?: boolean;
}): Promise<RecurringOccurrenceResponse[]> => {
  if (to > addUtcDays({ date: from, days: MAX_SUBSCRIPTION_OCCURRENCES_RANGE_DAYS - 1 })) {
    throw new ValidationError({
      message: t({ key: 'subscriptions.occurrencesRangeTooWide' }),
      details: { maxDays: MAX_SUBSCRIPTION_OCCURRENCES_RANGE_DAYS },
    });
  }

  const coveringPlannedIds = excludePlanned
    ? []
    : await findPendingPlannedIds({ userId, ignoreExpired: ignoreExpiredPlans });

  const [subscriptionOccurrences, loanOccurrences] = await Promise.all([
    getRecurringOccurrences({ userId, from, to, timezone, coveringPlannedIds }),
    includeLoans ? getLoanOccurrences({ userId, from, to, timezone }) : [],
  ]);
  const converted = await convertOccurrences({
    userId,
    occurrences: [...subscriptionOccurrences, ...loanOccurrences],
    timezone,
  });

  if (!converted.length) return [];

  const { decimals } = await getBaseCurrencyPrecision({ userId });
  return converted
    .map((occurrence): RecurringOccurrenceResponse => {
      const shared = {
        name: occurrence.name,
        date: occurrence.date,
        dueDate: occurrence.dueDate,
        transactionType: occurrence.transactionType,
        accountId: occurrence.accountId,
        categoryId: occurrence.categoryId,
        amount: occurrence.amount.toNumber(),
        currencyCode: occurrence.currencyCode,
        refAmount: occurrence.refAmount.toNumber(),
      };
      if (occurrence.subscriptionId !== null) return { ...shared, subscriptionId: occurrence.subscriptionId };
      const spending = loanSpending({ occurrence, decimals });
      return {
        ...shared,
        subscriptionId: null,
        loanId: occurrence.loanId,
        refPrincipal: loanRefPrincipal({ occurrence, decimals }).toNumber(),
        spending: { amount: spending.amount.toNumber(), refAmount: spending.refAmount.toNumber() },
      };
    })
    .toSorted((a, b) => a.date.localeCompare(b.date));
};
