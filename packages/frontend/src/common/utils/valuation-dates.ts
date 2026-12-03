import type { TransactionModel } from '@bt/shared/types';
import { format, parse } from 'date-fns';

const DAY_PATTERN = 'yyyy-MM-dd';

/** The server rejects valuations before this day. */
export const MIN_VALUATION_DATE = new Date(2000, 0, 1);

/** The calendar day the user picked, as the server's `yyyy-MM-dd`. A `Date` would serialise to UTC and can shift the day. */
export const toValuationDatePayload = ({ date }: { date: Date }): string => format(date, DAY_PATTERN);

/** A server `yyyy-MM-dd` day as local midnight of that day. */
export const fromValuationDatePayload = ({ value }: { value: string }): Date => parse(value, DAY_PATTERN, new Date());

/** A valuation shows on its `valueDate`: from UTC+12 on, its stored 12:00 UTC time is the next local day. */
export const getTransactionRowDate = ({
  transaction,
}: {
  transaction: Pick<TransactionModel, 'time' | 'valueDate'>;
}): Date =>
  transaction.valueDate ? fromValuationDatePayload({ value: transaction.valueDate }) : new Date(transaction.time);

/** A valuation's amount is the change the server derived from `valueSetTo`, so it reads as neither income nor expense. */
export const isValuation = ({ transaction }: { transaction: Pick<TransactionModel, 'valueSetTo'> }): boolean =>
  transaction.valueSetTo != null;
