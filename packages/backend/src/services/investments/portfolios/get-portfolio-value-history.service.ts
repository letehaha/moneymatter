import type { PortfolioValueHistoryInterval, PortfolioValueHistoryModel } from '@bt/shared/types';
import { INVESTMENT_TRANSACTION_CATEGORY } from '@bt/shared/types/investments';
import { toUtcDateString } from '@common/utils/date';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { logger } from '@js/utils';
import InvestmentTransaction from '@models/investments/investment-transaction.model';
import PortfolioTransfers from '@models/investments/portfolio-transfers.model';
import Portfolios from '@models/investments/portfolios.model';
import * as UsersCurrencies from '@models/users-currencies.model';
import { calculateRealizedGains } from '@services/investments/gains/gains-calculator.utils';
import { computeHoldingTotals } from '@services/investments/holdings/holding-totals';
import {
  computeTimeWeightedReturns,
  toMoneyString,
  toRatioString,
} from '@services/investments/portfolios/analytics/analytics-math';
import type { SecurityRow } from '@services/stats/get-combined-balance-history/types';
import { buildDenseDateRange } from '@services/stats/get-net-worth-drivers/date-range';
import {
  replayPortfolioValuation,
  type ValuationTransactionRow,
} from '@services/stats/get-net-worth-history/portfolio-value';
import { Big } from 'big.js';
import { format, isSameWeek, parseISO } from 'date-fns';
import { Op } from 'sequelize';

/** One security's cost basis and cumulative FIFO realized gain, in its own currency, at the end of each trading day. */
interface SecurityTimeline {
  currencyCode: string;
  entries: { day: string; costBasis: number; realizedGain: number }[];
}

// Same calculators the summary reads, run on each trading day's prefix, so the
// latest point matches the summary.
const buildSecurityTimelines = ({
  transactions,
  securitiesById,
}: {
  transactions: ValuationTransactionRow[];
  securitiesById: Map<string, SecurityRow>;
}): SecurityTimeline[] =>
  // ponytail: O(n²) per security via prefix replays; fold incrementally if a security reaches thousands of trades
  Array.from(
    Map.groupBy(transactions, (tx) => tx.securityId),
    ([securityId, txs]) => {
      const timeline: SecurityTimeline = {
        currencyCode: securitiesById.get(securityId)?.currencyCode ?? txs[0]!.currencyCode,
        entries: [],
      };
      let realizedGain = 0;
      let soldToday = false;

      txs.forEach((tx, index) => {
        const day = toUtcDateString(tx.date);
        soldToday ||= tx.category === INVESTMENT_TRANSACTION_CATEGORY.sell;
        const next = txs[index + 1];
        if (next && toUtcDateString(next.date) === day) return;

        const prefix = txs.slice(0, index + 1);
        if (soldToday) realizedGain = calculateRealizedGains(prefix).realizedGainValue;
        soldToday = false;

        const { costBasis } = computeHoldingTotals({
          transactions: prefix.map((leg) => ({
            category: leg.category,
            quantity: new Big(leg.quantity),
            amount: new Big(leg.amount),
            refAmount: new Big(leg.refAmount),
          })),
        });
        timeline.entries.push({ day, costBasis: costBasis.toNumber(), realizedGain });
      });

      return timeline;
    },
  );

const resolveFirstEventDate = async ({ portfolioId }: { portfolioId: string }): Promise<string | null> => {
  const [oldestTransaction, oldestTransfer] = await Promise.all([
    InvestmentTransaction.findOne({
      where: { portfolioId },
      order: [['date', 'ASC']],
      attributes: ['date'],
      raw: true,
    }),
    PortfolioTransfers.findOne({
      where: { [Op.or]: [{ fromPortfolioId: portfolioId }, { toPortfolioId: portfolioId }] },
      order: [['date', 'ASC']],
      attributes: ['date'],
      raw: true,
    }),
  ]);

  return (
    [oldestTransaction && toUtcDateString(oldestTransaction.date), oldestTransfer?.date]
      .filter((date): date is string => !!date)
      .toSorted()[0] ?? null
  );
};

/**
 * Signed base-currency flows across the portfolio's boundary, by day. Adjustments are performance, not
 * deposits. `depositsByDate` counts every row, `backfilledByDate` only the `affectsCash: false` ones, whose
 * money the cash replay never adds on the row's date.
 */
const loadExternalFlows = async ({
  userId,
  portfolioId,
  maxDate,
}: {
  userId: number;
  portfolioId: string;
  maxDate: string;
}) => {
  const transfers = await PortfolioTransfers.findAll({
    where: {
      userId,
      isAdjustment: false,
      date: { [Op.lte]: maxDate },
      [Op.or]: [{ fromPortfolioId: portfolioId }, { toPortfolioId: portfolioId }],
    },
    attributes: ['fromPortfolioId', 'toPortfolioId', 'refAmount', 'date', 'affectsCash'],
  });

  const depositsByDate = new Map<string, number>();
  const backfilledByDate = new Map<string, number>();
  for (const { fromPortfolioId, toPortfolioId, refAmount, date, affectsCash } of transfers) {
    if (fromPortfolioId === toPortfolioId) continue;
    const signed = toPortfolioId === portfolioId ? refAmount.toNumber() : -refAmount.toNumber();
    depositsByDate.set(date, (depositsByDate.get(date) ?? 0) + signed);
    if (!affectsCash) backfilledByDate.set(date, (backfilledByDate.get(date) ?? 0) + signed);
  }
  return { depositsByDate, backfilledByDate };
};

/**
 * Daily portfolio value in the summary's currency. Cost basis and realized gain
 * are converted at each day's rate, as the summary converts them at today's.
 * `toDisplayRate` converts base into `currencyCode` on a day; `foreignToDisplayRate` does the same for an
 * `extraCurrencyCodes` entry and returns null when no rate is stored for it.
 */
export const buildPortfolioValueHistory = async ({
  userId,
  portfolioId,
  from,
  to,
  extraCurrencyCodes = [],
}: {
  userId: number;
  portfolioId: string;
  from?: string;
  to?: string;
  extraCurrencyCodes?: string[];
}): Promise<
  PortfolioValueHistoryModel & {
    toDisplayRate: (params: { date: string }) => number;
    foreignToDisplayRate: (params: { currencyCode: string; date: string }) => number | null;
  }
> => {
  const portfolio = await findOrThrowNotFound({
    query: Portfolios.findOne({ where: { id: portfolioId, userId } }),
    message: t({ key: 'investments.portfolioNotFound' }),
  });

  const userCurrency = await findOrThrowNotFound({
    query: UsersCurrencies.getCurrency({ userId, isDefaultCurrency: true }),
    message: t({ key: 'investments.userBaseCurrencyNotFound' }),
  });
  const baseCurrencyCode = userCurrency.currency.code;
  let currencyCode = portfolio.displayCurrencyCode ?? baseCurrencyCode;

  const todayKey = format(new Date(), 'yyyy-MM-dd');
  const endDate = to && to < todayKey ? to : todayKey;
  // Days before the first event are all zero, so they are never emitted.
  const firstEventDate = await resolveFirstEventDate({ portfolioId });
  const startDate = firstEventDate ? (from && from > firstEventDate ? from : firstEventDate) : endDate;
  const dates = buildDenseDateRange({ boundaryDates: [startDate < endDate ? startDate : endDate, endDate] });

  const valuation = await replayPortfolioValuation({
    userId,
    portfolioIds: [portfolioId],
    baseCurrencyCode,
    snapshotDates: dates,
    extraCurrencyCodes: [currencyCode, ...extraCurrencyCodes],
  });

  if (!valuation) {
    return {
      currencyCode,
      toDisplayRate: () => 1,
      foreignToDisplayRate: () => null,
      points: dates.map((date) => ({
        date,
        totalValue: '0.00',
        holdingsValue: '0.00',
        cashValue: '0.00',
        costBasis: '0.00',
        realizedGain: '0.00',
        netDeposits: '0.00',
        timeWeightedReturn: toRatioString({ ratio: 0 }),
      })),
    };
  }

  const {
    transactions,
    securitiesById,
    holdingsValueByDate,
    cashInBaseByDate,
    openingCashByCurrency,
    getExchangeRate,
  } = valuation;

  // A currency lands in `missingRateCurrencies` only when no rate is stored for it at all, so probing a
  // single day decides the whole series. A probe un-records only what it added, so a 1:1 fallback the
  // replay already made still reaches the error log below.
  const missingBeforeProbe = new Set(valuation.missingRateCurrencies);
  const hasStoredRate = ({ code }: { code: string }) => {
    getExchangeRate(code, endDate);
    if (!valuation.missingRateCurrencies.has(code)) return true;
    if (!missingBeforeProbe.has(code)) valuation.missingRateCurrencies.delete(code);
    return false;
  };

  if (currencyCode !== baseCurrencyCode && !hasStoredRate({ code: currencyCode })) currencyCode = baseCurrencyCode;

  const toDisplayRate = ({ date }: { date: string }) =>
    currencyCode === baseCurrencyCode ? 1 : 1 / getExchangeRate(currencyCode, date);

  const ratedExtraCurrencies = new Set(extraCurrencyCodes.filter((code) => hasStoredRate({ code })));
  const foreignToDisplayRate = ({ currencyCode: foreignCode, date }: { currencyCode: string; date: string }) =>
    ratedExtraCurrencies.has(foreignCode) ? getExchangeRate(foreignCode, date) * toDisplayRate({ date }) : null;

  // Through today even when the window ends earlier: a later backfilled deposit still comes out of the cash.
  const { depositsByDate, backfilledByDate } = await loadExternalFlows({ userId, portfolioId, maxDate: todayKey });
  let netDeposits = 0;
  for (const [date, flow] of depositsByDate) {
    if (date < dates[0]!) netDeposits += flow * toDisplayRate({ date });
  }

  const openingCash = ({ date }: { date: string }) => {
    let total = 0;
    for (const [code, amount] of openingCashByCurrency) {
      if (amount !== 0) total += amount * getExchangeRate(code, date);
    }
    return total;
  };
  // Backfilled money is held out of the opening cash until its date. Shares, because the opening cash is revalued
  // daily. Scaled to take out at most all of it: the rest of the money sits in dated rows the replay already dates.
  const backfillShareByDate = new Map<string, number>();
  let totalShare = 0;
  for (const [date, flow] of backfilledByDate) {
    const opening = openingCash({ date });
    const share = opening === 0 ? 0 : flow / opening;
    backfillShareByDate.set(date, share);
    totalShare += share;
  }
  const heldOutFactor = totalShare <= 0 ? 0 : Math.min(1, 1 / totalShare);
  let pendingShare = 0;
  for (const [date, share] of backfillShareByDate) {
    if (date >= dates[0]!) pendingShare += share * heldOutFactor;
  }
  const timelines = buildSecurityTimelines({ transactions, securitiesById });
  const cursors = timelines.map(() => -1);

  const days = dates.map((date) => {
    let costBasis = 0;
    let realizedGain = 0;
    timelines.forEach(({ currencyCode: securityCurrency, entries }, index) => {
      let cursor = cursors[index]!;
      while (cursor + 1 < entries.length && entries[cursor + 1]!.day <= date) cursor += 1;
      cursors[index] = cursor;
      const entry = entries[cursor];
      if (!entry) return;
      const rate = getExchangeRate(securityCurrency, date);
      costBasis += entry.costBasis * rate;
      realizedGain += entry.realizedGain * rate;
    });

    const displayRate = toDisplayRate({ date });
    const holdingsValue = toMoneyString({ amount: (holdingsValueByDate.get(date) ?? 0) * displayRate });
    pendingShare -= (backfillShareByDate.get(date) ?? 0) * heldOutFactor;
    const heldOut = pendingShare * openingCash({ date });
    const cashValue = toMoneyString({ amount: ((cashInBaseByDate.get(date) ?? 0) - heldOut) * displayRate });

    netDeposits += (depositsByDate.get(date) ?? 0) * displayRate;

    return {
      date,
      totalValue: toMoneyString({ amount: Number(holdingsValue) + Number(cashValue) }),
      holdingsValue,
      cashValue,
      costBasis: toMoneyString({ amount: costBasis * displayRate }),
      realizedGain: toMoneyString({ amount: realizedGain * displayRate }),
      netDeposits: toMoneyString({ amount: netDeposits }),
    };
  });

  const returns = computeTimeWeightedReturns({
    days: days.map(({ date, holdingsValue, cashValue }) => ({
      holdingsValue: Number(holdingsValue),
      cashValue: Number(cashValue),
      flow:
        ((depositsByDate.get(date) ?? 0) - (backfilledByDate.get(date) ?? 0) * (1 - heldOutFactor)) *
        toDisplayRate({ date }),
    })),
  });
  const points = days.map((point, index) => ({
    ...point,
    timeWeightedReturn: toRatioString({ ratio: returns[index]! }),
  }));

  if (valuation.missingRateCurrencies.size > 0) {
    logger.error('Portfolio value history exchange rate fallback to 1:1', {
      userId,
      portfolioId,
      baseCurrency: baseCurrencyCode,
      currencies: Array.from(valuation.missingRateCurrencies),
    });
  }

  if (valuation.unpricedSecurityIds.size > 0) {
    logger.info('Portfolio value history valued holdings at cost basis for unpriced days', {
      userId,
      portfolioId,
      unpricedSecurityIds: Array.from(valuation.unpricedSecurityIds),
    });
  }

  const { unpricedSecurities } = valuation;

  return {
    currencyCode,
    points,
    ...(unpricedSecurities.length > 0 ? { degraded: { unpricedSecurities } } : {}),
    toDisplayRate,
    foreignToDisplayRate,
  };
};

const WEEKLY_AFTER_POINTS = 2 * 366;

const toWeekly = ({ points }: { points: PortfolioValueHistoryModel['points'] }) =>
  points.filter((point, index) => {
    const next = points[index + 1];
    if (index === 0 || !next) return true;
    return !isSameWeek(parseISO(point.date), parseISO(next.date), { weekStartsOn: 1 });
  });

export const getPortfolioValueHistory = async ({
  interval = 'day',
  ...params
}: Parameters<typeof buildPortfolioValueHistory>[0] & {
  interval?: PortfolioValueHistoryInterval;
}): Promise<PortfolioValueHistoryModel> => {
  const { currencyCode, points, degraded } = await buildPortfolioValueHistory(params);
  const isWeekly = interval === 'auto' && points.length > WEEKLY_AFTER_POINTS;
  return { currencyCode, points: isWeekly ? toWeekly({ points }) : points, ...(degraded ? { degraded } : {}) };
};
