import type { TransactionModel } from '@bt/shared/types';
import { format, parse } from 'date-fns';

const DAY_PATTERN = 'yyyy-MM-dd';

/** The calendar day the user picked, as the server's `yyyy-MM-dd`. A `Date` would serialise to UTC and can shift the day. */
export const toValuationDatePayload = ({ date }: { date: Date }): string => format(date, DAY_PATTERN);

/** A valuation shows on its `valueDate`: from UTC+12 on, its stored 12:00 UTC time is the next local day. */
export const getTransactionRowDate = ({
  transaction,
}: {
  transaction: Pick<TransactionModel, 'time' | 'valueDate'>;
}): Date =>
  transaction.valueDate ? parse(transaction.valueDate, DAY_PATTERN, new Date()) : new Date(transaction.time);

/** A valuation's amount is the change the server derived from `valueSetTo`, so it reads as neither income nor expense. */
export const isValuation = ({ transaction }: { transaction: Pick<TransactionModel, 'valueSetTo'> }): boolean =>
  transaction.valueSetTo != null;
