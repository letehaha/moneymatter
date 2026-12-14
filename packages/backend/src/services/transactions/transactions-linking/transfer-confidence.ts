import { Money } from '@common/types/money';

import { MS_PER_DAY, RECOMMENDATION_DAYS_RANGE, RECOMMENDATION_PERCENT_RANGE } from './constants';

const CONFIDENCE_WEIGHT_AMOUNT = 50;
const CONFIDENCE_WEIGHT_DATE = 30;
const CONFIDENCE_WEIGHT_CURRENCY = 20;

export function calculateConfidence({
  expenseRefAmount,
  matchRefAmount,
  expenseTime,
  matchTime,
  expenseCurrency,
  matchCurrency,
}: {
  expenseRefAmount: Money;
  matchRefAmount: Money;
  expenseTime: Date;
  matchTime: Date;
  expenseCurrency: string;
  matchCurrency: string;
}): number {
  // Amount proximity: 50% weight
  const maxAmountDiff = expenseRefAmount.multiply(RECOMMENDATION_PERCENT_RANGE).toNumber();
  const actualAmountDiff = matchRefAmount.subtract(expenseRefAmount).abs().toNumber();
  const amountScore =
    maxAmountDiff > 0 ? CONFIDENCE_WEIGHT_AMOUNT * (1 - actualAmountDiff / maxAmountDiff) : CONFIDENCE_WEIGHT_AMOUNT;

  // Date proximity: 30% weight
  const maxDaysDiff = RECOMMENDATION_DAYS_RANGE;
  const actualDaysDiff = Math.abs(expenseTime.getTime() - matchTime.getTime()) / MS_PER_DAY;
  const dateScore = CONFIDENCE_WEIGHT_DATE * (1 - Math.min(actualDaysDiff, maxDaysDiff) / maxDaysDiff);

  // Currency match: 20% weight
  const currencyScore = expenseCurrency === matchCurrency ? CONFIDENCE_WEIGHT_CURRENCY : 0;

  return Math.min(100, Math.max(0, Math.round(amountScore + dateScore + currencyScore)));
}
