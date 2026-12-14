import type { LoanEventApi, LoanPaymentSplitApi, LoanPaymentSplitStatus, RecordId } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import {
  buildSplitHistory,
  buildSplitNotes,
  lastMonthsPeriod,
  pickGranularity,
  shownParts,
} from './split-history-buckets';

// Mid-month, mid-day times keep local-month bucketing stable in any timezone.
const at = ({ year = 2026, month }: { year?: number; month: number }) =>
  new Date(year, month - 1, 15, 12).toISOString();

let nextId = 0;
const payment = ({
  month,
  year,
  status = 'split',
  principal = 6000,
  interest = 2500,
  fees = 25,
  total,
}: {
  month: number;
  year?: number;
  status?: LoanPaymentSplitStatus;
  principal?: number;
  interest?: number;
  fees?: number;
  total?: number;
}): LoanPaymentSplitApi => ({
  id: String(++nextId) as RecordId,
  transferId: `t-${nextId}`,
  time: at({ year, month }),
  status,
  total: total ?? principal + interest + fees,
  principal,
  interest: status === 'split' ? interest : null,
  fees: status === 'split' ? fees : null,
});

const YEAR_2026 = { from: new Date(2026, 0, 1), to: new Date(2026, 11, 31, 23, 59) };

describe('pickGranularity', () => {
  it('goes monthly up to 3 years, quarterly up to 6, yearly beyond', () => {
    expect(pickGranularity({ months: 36 })).toBe('month');
    expect(pickGranularity({ months: 37 })).toBe('quarter');
    expect(pickGranularity({ months: 72 })).toBe('quarter');
    expect(pickGranularity({ months: 73 })).toBe('year');
  });
});

describe('buildSplitHistory', () => {
  it('returns null without payments in the period, and clamps buckets to the first and last payment', () => {
    expect(buildSplitHistory({ payments: [], events: [], ...YEAR_2026 })).toBeNull();
    expect(buildSplitHistory({ payments: [payment({ month: 3, year: 2025 })], events: [], ...YEAR_2026 })).toBeNull();

    const history = buildSplitHistory({
      payments: [payment({ month: 3 }), payment({ month: 5 }), payment({ month: 3, year: 2025 })],
      events: [],
      ...YEAR_2026,
    })!;
    expect(history.granularity).toBe('month');
    expect(history.buckets.map((bucket) => bucket.start.getMonth())).toEqual([2, 3, 4]);
    expect(history.buckets[1]!.paymentsCount).toBe(0);
    expect(history.payments).toHaveLength(2);
    expect(history.parts).toEqual(['principal', 'interest', 'fees']);
  });

  it('maps each status to chart parts and marks which parts are known', () => {
    const history = buildSplitHistory({
      payments: [
        payment({ month: 1 }),
        payment({ month: 2, status: 'missing_interest', principal: 6000, total: 8500 }),
        payment({ month: 3, status: 'not_split', principal: 8500, total: 8500 }),
        payment({ month: 4, status: 'other_currency', principal: 6000, total: 6000 }),
      ],
      events: [],
      ...YEAR_2026,
    })!;
    const [split, missing, notSplit, other] = history.buckets;

    expect(split).toMatchObject({ principal: 6000, interest: 2500, fees: 25, notSplit: 0 });
    expect(split!.known).toEqual({ principal: true, interest: true, fees: true });
    expect(missing).toMatchObject({ principal: 6000, interest: 0, notSplit: 2500 });
    expect(missing!.known).toEqual({ principal: true, interest: false, fees: false });
    expect(notSplit).toMatchObject({ principal: 0, notSplit: 8500 });
    expect(notSplit!.known).toEqual({ principal: false, interest: false, fees: false });
    expect(other).toMatchObject({ principal: 6000, notSplit: 0 });
    expect(other!.known).toEqual({ principal: true, interest: false, fees: false });
    expect(history.unsplit.map((item) => item.status)).toEqual(['missing_interest', 'not_split']);
  });

  it('averages per month with payments in quarterly and yearly buckets', () => {
    const quarterly = buildSplitHistory({
      payments: [
        payment({ month: 1, year: 2023, principal: 1000, interest: 0, fees: 0 }),
        payment({ month: 2, year: 2023, principal: 3000, interest: 0, fees: 0 }),
        payment({ month: 6, year: 2026 }),
      ],
      events: [],
      from: new Date(2023, 0, 1),
      to: YEAR_2026.to,
    })!;
    expect(quarterly.granularity).toBe('quarter');
    expect(quarterly.buckets[0]).toMatchObject({ paymentsCount: 2, principal: 2000 });
    expect(quarterly.buckets).toHaveLength(14);

    const yearly = buildSplitHistory({
      payments: [payment({ month: 1, year: 2018 }), payment({ month: 2, year: 2018 }), payment({ month: 6 })],
      events: [],
      from: new Date(2018, 0, 1),
      to: YEAR_2026.to,
    })!;
    expect(yearly.granularity).toBe('year');
    expect(yearly.buckets).toHaveLength(9);
    expect(yearly.buckets[0]).toMatchObject({ paymentsCount: 2, principal: 6000 });
  });

  it('clips a bucket above twice the median total to the tallest other bar', () => {
    const payments = Array.from({ length: 12 }, (_, index) =>
      payment({ month: index + 1, principal: index === 9 ? 26000 : 6000 + index }),
    );
    const history = buildSplitHistory({ payments, events: [], ...YEAR_2026 })!;
    const october = history.buckets[9]!;

    expect(history.ceiling).toBe(6011 + 2525);
    expect(october.overflow).toBe(october.total - history.ceiling);
    expect(history.buckets.filter((bucket) => bucket.overflow > 0)).toHaveLength(1);
  });

  it('hides interest on a loan whose split payments never have any', () => {
    const history = buildSplitHistory({
      payments: [payment({ month: 1, interest: 0 }), payment({ month: 2, interest: 0 })],
      events: [],
      ...YEAR_2026,
    })!;
    expect(history.parts).toEqual(['principal', 'fees']);
    expect(history.noInterest).toBe(true);

    const unknown = buildSplitHistory({
      payments: [payment({ month: 1, status: 'missing_interest', total: 8000 })],
      events: [],
      ...YEAR_2026,
    })!;
    expect(unknown.noInterest).toBe(false);
  });
});

describe('buildSplitNotes', () => {
  it('lists the rate changes in the period by date', () => {
    const events: LoanEventApi[] = [
      { type: 'rate_change', at: at({ month: 3 }), from: 5.9, to: 6.6 },
      { type: 'rate_change', at: at({ month: 6 }), from: 6.6, to: 6.1 },
      { type: 'rate_change', at: at({ month: 3, year: 2020 }), from: 4, to: 5 },
      { type: 'note', at: at({ month: 2 }), text: 'hi' },
    ];
    const payments = [payment({ month: 1 }), payment({ month: 4, principal: 60000 }), payment({ month: 8 })];
    const history = buildSplitHistory({ payments, events, ...YEAR_2026 })!;

    expect(buildSplitNotes({ history }).map((note) => [note.kind, note.start.getMonth(), note.from, note.to])).toEqual([
      ['rateChange', 2, 5.9, 6.6],
      ['rateChange', 5, 6.6, 6.1],
    ]);
  });
});

describe('shownParts', () => {
  it('scales every part of a clipped bucket down to the ceiling', () => {
    const history = buildSplitHistory({
      payments: [
        payment({ month: 1 }),
        payment({ month: 2 }),
        payment({ month: 3, principal: 30000, interest: 5000, fees: 500 }),
      ],
      events: [],
      ...YEAR_2026,
    })!;
    const clipped = shownParts({ bucket: history.buckets[2]!, ceiling: history.ceiling });
    const regular = shownParts({ bucket: history.buckets[0]!, ceiling: history.ceiling });

    expect(clipped.principal + clipped.interest + clipped.fees + clipped.notSplit).toBeCloseTo(history.ceiling);
    expect(clipped.interest / clipped.principal).toBeCloseTo(5000 / 30000);
    expect(regular).toEqual({ principal: 6000, interest: 2500, fees: 25, notSplit: 0 });
  });
});

describe('lastMonthsPeriod', () => {
  it('runs from the start of the month count-1 months back to the end of this month', () => {
    const period = lastMonthsPeriod({ count: 12, today: new Date(2026, 11, 14) });
    expect(period).toEqual({ from: new Date(2026, 0, 1), to: new Date(2026, 11, 31, 23, 59, 59, 999) });
  });
});
