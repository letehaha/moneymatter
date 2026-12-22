import {
  type PayoffPoint,
  computeFixedPrincipalFromTerm,
  computeMinimumPaymentFromTerm,
  computePayoffScenario,
} from '@/common/utils/loan-payoff-schedule';
import { addMonths, differenceInCalendarMonths, getDaysInMonth, setDate, startOfDay } from 'date-fns';

/** Below this share of the original principal the actual and scheduled balances read as the same line. */
const SCHEDULE_GAP_MIN_SHARE = 0.01;

/**
 * The balance path the loan's terms set: the original principal amortized over the term at the
 * minimum payment, month by month from the start date. With a fixed principal, straight-line:
 * the same share of the original principal every month. Null without a term.
 */
export const buildScheduleSeries = ({
  originalPrincipal,
  interestRate,
  termMonths,
  startDate,
  decimals,
  fixedPrincipal = null,
}: {
  originalPrincipal: number;
  /** APR as percent. */
  interestRate: number;
  termMonths: number | null;
  startDate: Date;
  decimals: number;
  fixedPrincipal?: number | null;
}): PayoffPoint[] | null => {
  const isFixedPrincipal = fixedPrincipal != null;
  const payment = isFixedPrincipal
    ? computeFixedPrincipalFromTerm({ principal: originalPrincipal, termMonths, decimals })
    : computeMinimumPaymentFromTerm({ principal: originalPrincipal, interestRate, termMonths, decimals });
  if (payment === null) return null;
  const scenario = computePayoffScenario({
    balance: originalPrincipal,
    interestRate,
    payment,
    today: startDate,
    decimals,
    isFixedPrincipal,
  });
  return scenario.paysOff ? scenario.points : null;
};

/**
 * How far the outstanding balance is below the schedule today: positive when ahead, negative when
 * behind. Null when there is no schedule or the gap is too small to tell the lines apart.
 */
export const scheduleGap = ({
  schedule,
  startDate,
  today,
  outstanding,
  originalPrincipal,
}: {
  schedule: PayoffPoint[] | null;
  startDate: Date;
  today: Date;
  outstanding: number;
  originalPrincipal: number;
}): number | null => {
  if (!schedule?.length) return null;
  const month = Math.max(0, differenceInCalendarMonths(today, startDate));
  const scheduled = schedule[Math.min(month, schedule.length - 1)]!.balance;
  const gap = scheduled - outstanding;
  return Math.abs(gap) < originalPrincipal * SCHEDULE_GAP_MIN_SHARE ? null : gap;
};

/** The next payment day on or after today; a day past the month's end falls on its last day. */
export const nextPaymentDate = ({
  paymentDayOfMonth,
  today,
}: {
  paymentDayOfMonth: number | null;
  today: Date;
}): Date | null => {
  if (!paymentDayOfMonth) return null;
  const day = startOfDay(today);
  const inMonth = (month: Date) => setDate(month, Math.min(paymentDayOfMonth, getDaysInMonth(month)));
  const thisMonth = inMonth(day);
  return thisMonth >= day ? thisMonth : inMonth(addMonths(setDate(day, 1), 1));
};
