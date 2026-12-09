import { differenceInCalendarMonths, parseISO } from 'date-fns';

/** A loan whose first linked payment is this many months after its start likely has older payments unlinked. */
const MISSING_PAYMENTS_GAP_MONTHS = 2;

export const looksLikeMissingPayments = ({
  startDate,
  firstPaymentAt,
}: {
  /** yyyy-MM-dd. */
  startDate: string;
  /** ISO time of the earliest linked payment, null without payments. */
  firstPaymentAt: string | null;
}): boolean =>
  firstPaymentAt !== null &&
  differenceInCalendarMonths(parseISO(firstPaymentAt), parseISO(startDate)) > MISSING_PAYMENTS_GAP_MONTHS;
