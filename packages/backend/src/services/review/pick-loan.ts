import type { RecordId } from '@bt/shared/types';
import type { Money } from '@common/types/money';

const MIN_LENDER_NAME_LENGTH = 3;
const DUE_DAY_TOLERANCE = 5;
const AVERAGE_MONTH_DAYS = 30;

export interface LoanCandidate {
  accountId: RecordId;
  currencyCode: string;
  /** Planned payment, else the minimum one. A zero amount counts as not set. */
  expectedPayment: Money | null;
  paymentDayOfMonth: number | null;
  /** Normalized with `normalizePayeeName`. */
  lenderName: string;
  /** Payees of the payments already linked to this loan. */
  payeeIds: ReadonlySet<string>;
}

export interface PaymentCandidate {
  amount: Money;
  currencyCode: string;
  dayOfMonth: number;
  payeeId: string | null;
  /** Payee name, merchant and note, normalized with `normalizePayeeName`. */
  text: string;
}

const isNearDueDay = ({ day, dueDay }: { day: number; dueDay: number }) => {
  const distance = Math.abs(day - dueDay);
  return Math.min(distance, AVERAGE_MONTH_DAYS - distance) <= DUE_DAY_TOLERANCE;
};

/**
 * The loan a payment most likely belongs to, or null when none or several fit equally well.
 * A payment fits by its payee or the lender's name, unless its amount is under half or over twice the
 * expected one (a bank fee from the lender), or by the exact expected amount close to the due day.
 */
export const pickLoan = ({
  payment,
  loans,
}: {
  payment: PaymentCandidate;
  loans: LoanCandidate[];
}): LoanCandidate | null => {
  const fitting = loans.flatMap((loan) => {
    const expected = loan.currencyCode === payment.currencyCode ? loan.expectedPayment : null;
    const isExactAmount = Boolean(expected?.equals(payment.amount));

    const isKnownPayee = payment.payeeId !== null && loan.payeeIds.has(payment.payeeId);
    const isLenderNamed =
      loan.lenderName.length >= MIN_LENDER_NAME_LENGTH && ` ${payment.text} `.includes(` ${loan.lenderName} `);
    if (isKnownPayee || isLenderNamed) {
      const isPlausible =
        !expected || (payment.amount.gte(expected.divide(2)) && payment.amount.lte(expected.multiply(2)));
      return isPlausible ? [{ loan, isExactAmount }] : [];
    }

    const isDue =
      loan.paymentDayOfMonth !== null && isNearDueDay({ day: payment.dayOfMonth, dueDay: loan.paymentDayOfMonth });
    return isExactAmount && isDue ? [{ loan, isExactAmount }] : [];
  });

  if (fitting.length === 1) return fitting[0]!.loan;
  const exact = fitting.filter((fit) => fit.isExactAmount);
  return exact.length === 1 ? exact[0]!.loan : null;
};
