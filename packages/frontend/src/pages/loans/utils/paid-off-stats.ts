import type { LoanEventApi } from '@bt/shared/types';
import { addMonths, differenceInCalendarMonths, parseISO } from 'date-fns';

/**
 * Pure helpers for the paid-off ("settled") loan state: when it closed, how long it ran and how far
 * ahead of its contractual term it closed. No user-facing text is produced here.
 */

const MONTHS_PER_YEAR = 12;

interface LoanDurationParts {
  /** Whole calendar months the loan was open, floored at 0. */
  totalMonths: number;
  years: number;
  /** Remaining months after whole years (0..11). */
  months: number;
}

/** Whole-month span between the open and close dates, split into years + months. */
export function getLoanDurationParts({ start, end }: { start: Date; end: Date }): LoanDurationParts {
  const totalMonths = Math.max(0, differenceInCalendarMonths(end, start));
  return {
    totalMonths,
    years: Math.floor(totalMonths / MONTHS_PER_YEAR),
    months: totalMonths % MONTHS_PER_YEAR,
  };
}

/**
 * Months the loan closed ahead of its contractual end (startDate + termMonths).
 * Null when the loan has no term; 0 when it closed on or after schedule.
 */
export function getMonthsEarly({
  startDate,
  termMonths,
  closedDate,
}: {
  startDate: Date;
  termMonths: number | null;
  closedDate: Date;
}): number | null {
  if (termMonths == null || termMonths <= 0) return null;
  const scheduledEnd = addMonths(startDate, termMonths);
  const early = differenceInCalendarMonths(scheduledEnd, closedDate);
  return early > 0 ? early : 0;
}

/** A reopen-then-repay appends another `paid_off` event, so the last one is the close date. */
export function getClosedDate({ events }: { events: LoanEventApi[] }): Date | null {
  const at = events.filter((event) => event.type === 'paid_off').at(-1)?.at;
  return at ? parseISO(at) : null;
}
