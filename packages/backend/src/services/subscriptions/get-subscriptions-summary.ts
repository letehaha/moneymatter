import { resolveRecurrenceStep, type PresetFrequency, type RecurrenceInput } from '@bt/shared/subscriptions/recurrence';
import {
  API_ERROR_CODES,
  DEFAULT_INCOME_LOOKBACK_MONTHS,
  type IncomeLookbackMonths,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_TYPES,
  type SubscriptionsSummary,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { getConversionDecimals, getCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { toZonedDateString } from '@common/utils/date';
import { t } from '@i18n/index';
import { CustomError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Subscriptions from '@models/subscriptions.model';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import { calculateRefAmountFromParams } from '@services/calculate-ref-amount.service';
import { withTransaction } from '@services/common/with-transaction';
import { ensureUserBaseCurrency } from '@services/currencies/ensure-base-currency.service';
import { getLoanOccurrences } from '@services/loans/get-loan-occurrences.service';
import { statsTransactions } from '@services/stats/stats-transactions';
import * as userExchangeRateService from '@services/user-exchange-rate';
import { endOfMonth, startOfMonth, subMonths } from 'date-fns';
import groupBy from 'lodash/groupBy';
import { Op } from 'sequelize';

import { convertOccurrences } from './recurring-occurrences';

const getAverageMonthlyIncome = async ({
  userId,
  lookbackMonths,
}: {
  userId: number;
  lookbackMonths: IncomeLookbackMonths;
}): Promise<Money> => {
  const now = new Date();
  const from = startOfMonth(subMonths(now, lookbackMonths));
  const to = endOfMonth(subMonths(now, 1));

  const { rows: incomeTxs } = await statsTransactions({
    access: { creator: userId },
    planned: 'exclude',
    refunds: 'ignore',
    loanPrincipal: 'gross',
    window: { from, to },
    where: { transactionType: TRANSACTION_TYPES.income },
    attributes: ['refAmount'],
  });

  let total = Money.zero();
  for (const tx of incomeTxs) {
    total = total.add(tx.refAmount);
  }

  return total.divide(lookbackMonths);
};

const MONTHLY_MULTIPLIERS: Record<PresetFrequency, number> = {
  [SUBSCRIPTION_FREQUENCIES.weekly]: 4.33,
  [SUBSCRIPTION_FREQUENCIES.biweekly]: 2.17,
  [SUBSCRIPTION_FREQUENCIES.semiMonthly]: 2,
  [SUBSCRIPTION_FREQUENCIES.monthly]: 1,
  [SUBSCRIPTION_FREQUENCIES.quarterly]: 1 / 3,
  [SUBSCRIPTION_FREQUENCIES.semiAnnual]: 1 / 6,
  [SUBSCRIPTION_FREQUENCIES.annual]: 1 / 12,
};

/** Occurrences per month of one unit of a custom step, on the scale the preset table uses. */
const UNIT_MONTHLY_MULTIPLIERS: Record<SUBSCRIPTION_INTERVAL_UNITS, number> = {
  [SUBSCRIPTION_INTERVAL_UNITS.day]: 30.44,
  [SUBSCRIPTION_INTERVAL_UNITS.week]: 4.33,
  [SUBSCRIPTION_INTERVAL_UNITS.month]: 1,
  [SUBSCRIPTION_INTERVAL_UNITS.year]: 1 / 12,
};

const monthlyMultiplier = ({ frequency, intervalUnit, intervalCount }: RecurrenceInput): number => {
  if (frequency !== SUBSCRIPTION_FREQUENCIES.custom) return MONTHLY_MULTIPLIERS[frequency];
  const step = resolveRecurrenceStep({ frequency, intervalUnit, intervalCount });
  return UNIT_MONTHLY_MULTIPLIERS[step.unit] / step.count;
};

interface GetSubscriptionsSummaryParams {
  userId: number;
  type?: SUBSCRIPTION_TYPES;
  lookbackMonths?: IncomeLookbackMonths;
  /** Counts loan payments as expenses, and returns their share as `loans`. Ignored with `type`: a loan has none. */
  includeLoans?: boolean;
  /** IANA zone whose calendar days date the loan payments. */
  timezone?: string;
}

/** Twelve monthly payments fall within this many days, the first one up to two months away. */
const YEAR_OF_LOAN_PAYMENTS_DAYS = 400;

/** Each loan's next payment and its next 12 (fewer when it ends sooner), in the base currency. */
const getLoanCosts = async ({ userId, timezone }: { userId: number; timezone: string }) => {
  const to = addUtcDays({
    date: toZonedDateString({ date: new Date(), timezone }),
    days: YEAR_OF_LOAN_PAYMENTS_DAYS,
  });
  const occurrences = await getLoanOccurrences({ userId, to, timezone });
  const converted = await convertOccurrences({ userId, occurrences, timezone });
  const perLoan = Object.values(groupBy(converted, 'loanId')).map((payments) =>
    payments.slice(0, 12).map(({ refAmount }) => refAmount),
  );
  return {
    monthly: Money.sum(perLoan.map(([next]) => next!)),
    yearly: Money.sum(perLoan.flat()),
    count: perLoan.length,
  };
};

const getSubscriptionsSummaryImpl = async ({
  userId,
  type,
  lookbackMonths = DEFAULT_INCOME_LOOKBACK_MONTHS,
  includeLoans = false,
  timezone = 'UTC',
}: GetSubscriptionsSummaryParams): Promise<SubscriptionsSummary> => {
  const where: Record<string, unknown> = {
    userId,
    isActive: true,
    expectedAmount: { [Op.ne]: null },
    expectedCurrencyCode: { [Op.ne]: null },
  };
  if (type) where.type = type;

  const subscriptions = await Subscriptions.findAll({
    where,
    attributes: [
      'id',
      'expectedAmount',
      'expectedCurrencyCode',
      'frequency',
      'intervalUnit',
      'intervalCount',
      'transactionType',
    ],
  });

  // A user with no base currency row cannot have subscription amounts converted
  // into a reporting currency. Resolve (and self-heal a missing) base currency,
  // handing a subscription's own expected currency as the last-resort signal
  // when the user has no accounts or connected currencies to adopt from.
  const userCurrency = await ensureUserBaseCurrency({
    userId,
    fallbackCurrencyCode: subscriptions.find((sub) => sub.expectedCurrencyCode)?.expectedCurrencyCode ?? undefined,
  });

  const baseCurrencyCode = userCurrency.currency.code;

  let totalMonthlyCost = Money.zero();
  let totalMonthlyIncome = Money.zero();
  let activeExpenseCount = 0;
  let activeIncomeCount = 0;
  const unconnectedCurrencies = new Set<string>();

  // One rate lookup per distinct currency: every lookup queries the user's
  // currency connection before any cache, so a per-subscription call is an N+1.
  const now = new Date();
  const baseRates = new Map<string, number>();

  for (const sub of subscriptions) {
    const isIncome = sub.transactionType === TRANSACTION_TYPES.income;
    if (isIncome) {
      activeIncomeCount++;
    } else {
      activeExpenseCount++;
    }

    try {
      const currencyCode = sub.expectedCurrencyCode!;
      let rate = baseRates.get(currencyCode);
      if (rate === undefined) {
        ({ rate } = await userExchangeRateService.getExchangeRate({
          userId,
          date: now,
          baseCode: currencyCode,
          quoteCode: baseCurrencyCode,
        }));
        baseRates.set(currencyCode, rate);
      }
      const refAmount = calculateRefAmountFromParams({
        amount: sub.expectedAmount!,
        rate,
        ...(await getConversionDecimals({
          userId,
          definitionOwnerUserId: userId,
          baseCode: currencyCode,
          quoteCode: baseCurrencyCode,
        })),
      });

      const multiplier = monthlyMultiplier(sub);
      const monthlyAmount = refAmount.multiply(multiplier);
      if (isIncome) {
        totalMonthlyIncome = totalMonthlyIncome.add(monthlyAmount);
      } else {
        totalMonthlyCost = totalMonthlyCost.add(monthlyAmount);
      }
    } catch (e) {
      // A currency the user never connected is user-fixable: collect every
      // offending code and fail the request with an actionable error below,
      // instead of silently understating the totals. Other conversion
      // failures (e.g. provider gaps) keep the skip-and-warn behavior.
      if (e instanceof CustomError && e.code === API_ERROR_CODES.currencyNotConnected && sub.expectedCurrencyCode) {
        unconnectedCurrencies.add(sub.expectedCurrencyCode);
      } else {
        logger.warn(`Skipping subscription ${sub.id} in summary: currency conversion failed`, {
          currencyCode: sub.expectedCurrencyCode,
          error: e,
        });
      }
    }
  }

  if (unconnectedCurrencies.size > 0) {
    const currencyCodes = [...unconnectedCurrencies];
    throw new ValidationError({
      code: API_ERROR_CODES.currencyNotConnected,
      message: t({
        key: 'subscriptions.summaryCurrencyNotConnected',
        variables: { currencyCodes: currencyCodes.join(', ') },
      }),
      details: { currencyCodes },
    });
  }

  const loans = includeLoans && !type ? await getLoanCosts({ userId, timezone }) : null;

  // The totals are base-currency figures, shown at the base currency's decimals.
  const baseDecimals = await getCurrencyDecimals({ userId, code: baseCurrencyCode });
  const monthlyIncomeMoney = totalMonthlyIncome.round(baseDecimals);

  const averageMonthlyIncomeMoney = (await getAverageMonthlyIncome({ userId, lookbackMonths })).round(baseDecimals);
  const averageMonthlyIncome = averageMonthlyIncomeMoney.toNumber();

  const expenseFigures = ({ monthly, yearly }: { monthly: Money; yearly: Money }) => {
    const estimatedMonthlyCost = monthly.round(baseDecimals).toNumber();
    return {
      estimatedMonthlyCost,
      projectedYearlyCost: yearly.round(baseDecimals).toNumber(),
      percentOfIncome:
        averageMonthlyIncome > 0 ? Math.round((estimatedMonthlyCost / averageMonthlyIncome) * 1000) / 10 : null,
    };
  };

  return {
    ...expenseFigures({
      monthly: totalMonthlyCost.add(loans?.monthly ?? Money.zero()),
      yearly: totalMonthlyCost.multiply(12).add(loans?.yearly ?? Money.zero()),
    }),
    expectedMonthlyIncome: monthlyIncomeMoney.toNumber(),
    activeCount: { expense: activeExpenseCount + (loans?.count ?? 0), income: activeIncomeCount },
    currencyCode: baseCurrencyCode,
    averageMonthlyIncome,
    lookbackMonths,
    ...(loans && { loans: { ...expenseFigures(loans), activeCount: loans.count } }),
  };
};

export const getSubscriptionsSummary = withTransaction(getSubscriptionsSummaryImpl);
