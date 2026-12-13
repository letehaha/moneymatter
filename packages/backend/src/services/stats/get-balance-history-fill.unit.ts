import { describe, expect, it } from '@jest/globals';

import { aggregateBalanceTrendData, fillPerAccountBalanceSeries, toBalanceDateKey } from './get-balance-history';

type Row = { accountId: string; date: string | Date; amount: number };

/** Reference fill: a per-(account, day) lookup over every day in the range. */
const referenceFill = ({
  data,
  from,
  to,
  openingMinorByAccount,
  debtStartByAccount,
}: {
  data: Row[];
  from?: string;
  to?: string;
  openingMinorByAccount?: Map<string, number>;
  debtStartByAccount?: Map<string, string>;
}): Record<string, Record<string, number>> => {
  if (!data.length) return {};
  const accountIds = new Set(data.map((item) => item.accountId));
  const sortedDates = Array.from(new Set(data.map((item) => toBalanceDateKey(item.date)))).toSorted();
  const firstDate = from ? new Date(from) : new Date(sortedDates[0]!);
  const lastDate = to ? new Date(to) : new Date(sortedDates[sortedDates.length - 1]!);
  const allDates: string[] = [];
  // oxlint-disable-next-line no-unmodified-loop-condition -- dt is mutated via setUTCDate()
  for (let dt = new Date(firstDate); dt <= lastDate; dt.setUTCDate(dt.getUTCDate() + 1)) {
    allDates.push(toBalanceDateKey(dt));
  }
  const byKey = new Map<string, number>();
  const earliestByAccount = new Map<string, { dateStr: string; minor: number }>();
  for (const item of data) {
    const dateStr = toBalanceDateKey(item.date);
    byKey.set(`${item.accountId}_${dateStr}`, item.amount);
    const earliest = earliestByAccount.get(item.accountId);
    if (!earliest || dateStr < earliest.dateStr) earliestByAccount.set(item.accountId, { dateStr, minor: item.amount });
  }
  const result: Record<string, Record<string, number>> = {};
  for (const accountId of accountIds) {
    const earliest = earliestByAccount.get(accountId)!;
    const openingMinor = openingMinorByAccount?.get(accountId);
    const debtStart = debtStartByAccount?.get(accountId);
    let current = 0;
    const series: Record<string, number> = {};
    for (const date of allDates) {
      const actual = byKey.get(`${accountId}_${date}`);
      if (actual !== undefined) current = actual;
      else if (date < earliest.dateStr) current = openingMinor !== undefined ? openingMinor : earliest.minor;
      else if (date === earliest.dateStr) current = earliest.minor;
      series[date] = debtStart && date < debtStart ? 0 : current;
    }
    result[accountId] = series;
  }
  return result;
};

const pick = ({ series, dates }: { series: Record<string, Record<string, number>>; dates: string[] }) =>
  Object.fromEntries(
    Object.entries(series).map(([accountId, days]) => [
      accountId,
      Object.fromEntries(dates.map((date) => [date, days[date]!])),
    ]),
  );

const DATA: Row[] = [
  // Starts mid-range: back-fills from opening (when given) or its earliest value.
  { accountId: 'b', date: '2026-01-05', amount: 500 },
  { accountId: 'a', date: new Date('2026-01-01'), amount: 100 },
  { accountId: 'a', date: '2026-01-03', amount: 130 },
  // Out of order and a same-day duplicate: the later input row wins that day.
  { accountId: 'b', date: '2026-01-09', amount: 900 },
  { accountId: 'b', date: '2026-01-07', amount: 700 },
  { accountId: 'b', date: '2026-01-07', amount: 710 },
  // Gap 01-04..01-09, then one more row.
  { accountId: 'a', date: '2026-01-10', amount: 1000 },
  // Before `from`: never carries into the range.
  { accountId: 'c', date: '2025-12-20', amount: 42 },
  { accountId: 'c', date: '2026-01-06', amount: 60 },
  // Loan whose debt starts mid-range while its value keeps carrying.
  { accountId: 'loan', date: '2026-01-02', amount: -5000 },
  { accountId: 'loan', date: '2026-01-04', amount: -4800 },
];

const RANGE = { from: '2026-01-01', to: '2026-01-12' };
const OPTIONS = {
  openingMinorByAccount: new Map([
    ['b', 450],
    ['loan', -5100],
  ]),
  debtStartByAccount: new Map([['loan', '2026-01-05']]),
};

describe('balance fill', () => {
  it('matches the reference daily fill, densely and on target dates', () => {
    const dense = fillPerAccountBalanceSeries({ data: DATA, ...RANGE, ...OPTIONS });
    const reference = referenceFill({ data: DATA, ...RANGE, ...OPTIONS });
    expect(dense).toStrictEqual(reference);
    expect(Object.keys(dense)).toEqual(Object.keys(reference));
    expect(dense.a!['2026-01-08']).toBe(130);
    expect(dense.b!['2026-01-02']).toBe(450);
    expect(dense.b!['2026-01-07']).toBe(710);
    expect(dense.c!['2026-01-03']).toBe(0);
    expect(dense.loan!['2026-01-04']).toBe(0);
    expect(dense.loan!['2026-01-05']).toBe(-4800);

    for (const targetDates of [
      ['2026-01-01', '2026-01-12'],
      ['2026-01-02', '2026-01-06', '2026-01-08'],
      ['2026-01-11'],
      ['2026-01-05', '2026-01-07', '2026-01-10'],
      [],
    ]) {
      expect(fillPerAccountBalanceSeries({ data: DATA, ...RANGE, ...OPTIONS, targetDates })).toStrictEqual(
        pick({ series: reference, dates: targetDates }),
      );
    }

    // Without opening balances, days before an account's first row read its earliest value.
    const noOpening = { debtStartByAccount: OPTIONS.debtStartByAccount };
    expect(fillPerAccountBalanceSeries({ data: DATA, ...RANGE, ...noOpening })).toStrictEqual(
      referenceFill({ data: DATA, ...RANGE, ...noOpening }),
    );

    // Without from/to the range spans the rows.
    expect(fillPerAccountBalanceSeries({ data: DATA })).toStrictEqual(referenceFill({ data: DATA }));
    expect(fillPerAccountBalanceSeries({ data: [] })).toStrictEqual({});
  });

  it('sums the same values per date as the per-account fill', () => {
    const reference = referenceFill({ data: DATA, ...RANGE, ...OPTIONS });
    const dates = Object.keys(reference.a!);
    const expected = dates.map((date) => ({
      date,
      amount: Object.values(reference).reduce((sum, days) => sum + days[date]!, 0),
    }));

    expect(aggregateBalanceTrendData({ data: DATA, ...RANGE, ...OPTIONS })).toStrictEqual(expected);

    const targetDates = ['2026-01-03', '2026-01-07', '2026-01-12'];
    expect(aggregateBalanceTrendData({ data: DATA, ...RANGE, ...OPTIONS, targetDates })).toStrictEqual(
      expected.filter((item) => targetDates.includes(item.date)),
    );
    expect(aggregateBalanceTrendData({ data: [], ...RANGE, debtStartByAccount: new Map() })).toStrictEqual([]);
  });
});
