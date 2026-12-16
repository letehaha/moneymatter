import type { TransactionModel } from '@bt/shared/types';
import { getYear } from 'date-fns';

import { getTransactionRowDate } from './valuation-dates';

export const areTransactionsInOneYear = ({
  transactions,
}: {
  transactions: Pick<TransactionModel, 'time' | 'valueDate'>[];
}): boolean => new Set(transactions.map((transaction) => getYear(getTransactionRowDate({ transaction })))).size <= 1;
