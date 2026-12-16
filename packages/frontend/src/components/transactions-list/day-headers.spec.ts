import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { enUS, uk } from 'date-fns/locale';
import { describe, expect, it } from 'vitest';

import {
  getDayHeaderLabel,
  getFlowPadding,
  insertDayHeaders,
  isDayHeader,
  sumNetByDay,
  withDayHeaderOfFirstRow,
} from './day-headers';

const NOW = new Date(2026, 11, 16, 10, 0);

const label = ({ date, locale = enUS, intlLocale = 'en' }: { date: Date; locale?: typeof enUS; intlLocale?: string }) =>
  getDayHeaderLabel({ date, now: NOW, locale, intlLocale });

const tx = ({
  time,
  refAmount,
  type = TRANSACTION_TYPES.expense,
  nature = TRANSACTION_TRANSFER_NATURE.not_transfer,
  matchedRefAmount,
  valueSetTo,
}: {
  time: Date;
  refAmount: number;
  type?: TRANSACTION_TYPES;
  nature?: TRANSACTION_TRANSFER_NATURE;
  matchedRefAmount?: number;
  valueSetTo?: number;
}) =>
  ({
    time: time.toISOString(),
    valueDate: null,
    refAmount,
    matchedRefAmount,
    transactionType: type,
    transferNature: nature,
    valueSetTo: valueSetTo ?? null,
  }) as unknown as TransactionModel;

const byTime = (transaction: TransactionModel) => new Date(transaction.time);

describe('insertDayHeaders', () => {
  it('adds a header at each local day change and skips undated rows', () => {
    const rows = [
      { id: 'a', date: new Date(2026, 11, 16, 23, 59) },
      { id: 'b', date: new Date(2026, 11, 16, 0, 1) },
      { id: 'toggle', date: null },
      { id: 'c', date: new Date(2026, 11, 15, 23, 59) },
      { id: 'd', date: new Date(2026, 11, 14, 12, 0) },
    ];
    const result = insertDayHeaders({ rows, getDate: (row) => row.date });

    expect(result.map((row) => (isDayHeader(row) ? `H:${row.dayKey}` : row.id))).toEqual([
      'H:2026-12-16',
      'a',
      'b',
      'toggle',
      'H:2026-12-15',
      'c',
      'H:2026-12-14',
      'd',
    ]);
    expect(insertDayHeaders({ rows: [], getDate: () => null })).toEqual([]);

    const repeated = insertDayHeaders({
      rows: [new Date(2026, 11, 16), new Date(2026, 11, 15), new Date(2026, 11, 16)],
      getDate: (date) => date,
    }).filter(isDayHeader);
    expect(repeated.map((header) => header.key)).toEqual(['2026-12-16', '2026-12-15', '2026-12-16~1']);
  });
});

describe('sumNetByDay', () => {
  it('nets income and expense per local day, ignores internal transfers, prefers the matched amount', () => {
    const totals = sumNetByDay({
      transactions: [
        tx({ time: new Date(2026, 11, 16, 9), refAmount: 50 }),
        tx({ time: new Date(2026, 11, 16, 23, 30), refAmount: 200, type: TRANSACTION_TYPES.income }),
        tx({ time: new Date(2026, 11, 16, 8), refAmount: 1000, nature: TRANSACTION_TRANSFER_NATURE.common_transfer }),
        tx({ time: new Date(2026, 11, 15, 0, 5), refAmount: 80, matchedRefAmount: 30 }),
        tx({ time: new Date(2026, 11, 15, 12), refAmount: 500, type: TRANSACTION_TYPES.income, valueSetTo: 9000 }),
      ],
      getDate: byTime,
    });

    expect(totals.get('2026-12-16')).toBe(150);
    expect(totals.get('2026-12-15')).toBe(-30);
    expect(totals.size).toBe(2);
  });
});

describe('withDayHeaderOfFirstRow', () => {
  const H = { type: 'day-header' };
  const rows = ['planned', H, 'a', 'b', 'c', H, 'd'];

  it('prepends the header of the first index only when it lies above the range', () => {
    expect(withDayHeaderOfFirstRow({ rows, indexes: [3, 4, 5, 6] })).toEqual([1, 3, 4, 5, 6]);
    expect(withDayHeaderOfFirstRow({ rows, indexes: [1, 2] })).toEqual([1, 2]);
    expect(withDayHeaderOfFirstRow({ rows, indexes: [0, 1] })).toEqual([0, 1]);
    expect(withDayHeaderOfFirstRow({ rows, indexes: [] })).toEqual([]);
  });
});

describe('getFlowPadding', () => {
  it('places an injected header right above the next row and keeps the total height', () => {
    const header = { start: 100, end: 148, size: 48 };
    const rows = [
      { start: 600, end: 660, size: 60 },
      { start: 660, end: 720, size: 60 },
    ];
    expect(getFlowPadding({ items: [header, ...rows], scrollMargin: 100, totalSize: 2000 })).toEqual({
      top: 600 - 48 - 100,
      bottom: 2000 - (720 - 100),
    });
    expect(getFlowPadding({ items: rows, scrollMargin: 100, totalSize: 2000 })).toEqual({ top: 500, bottom: 1380 });
    expect(getFlowPadding({ items: [], scrollMargin: 100, totalSize: 2000 })).toEqual({ top: 0, bottom: 0 });
  });
});

describe('getDayHeaderLabel', () => {
  it('uses relative words, then weekdays for the past week, then dates', () => {
    expect(label({ date: new Date(2026, 11, 16, 23, 0) })).toEqual({ primary: 'Today', secondary: '16 Dec' });
    expect(label({ date: new Date(2026, 11, 15) })).toEqual({ primary: 'Yesterday', secondary: '15 Dec' });
    expect(label({ date: new Date(2026, 11, 17) })).toEqual({ primary: 'Tomorrow', secondary: '17 Dec' });
    expect(label({ date: new Date(2026, 11, 14) })).toEqual({ primary: 'Monday', secondary: '14 Dec' });
    expect(label({ date: new Date(2026, 11, 10) })).toEqual({ primary: 'Thursday', secondary: '10 Dec' });
    expect(label({ date: new Date(2026, 11, 9) })).toEqual({ primary: 'Wed, 9 Dec', secondary: null });
    expect(label({ date: new Date(2026, 11, 19) })).toEqual({ primary: 'Sat, 19 Dec', secondary: null });
    expect(label({ date: new Date(2025, 11, 30) })).toEqual({ primary: 'Tue, 30 Dec 2025', secondary: null });
    expect(
      getDayHeaderLabel({ date: new Date(2026, 11, 31), now: new Date(2027, 0, 1), locale: enUS, intlLocale: 'en' }),
    ).toEqual({ primary: 'Yesterday', secondary: '31 Dec 2026' });
  });

  it('localizes and capitalizes the relative words and weekdays', () => {
    expect(label({ date: new Date(2026, 11, 15), locale: uk, intlLocale: 'uk' }).primary).toMatch(/^[ВУ]чора$/);
    expect(label({ date: new Date(2026, 11, 14), locale: uk, intlLocale: 'uk' }).primary).toBe('Понеділок');
  });
});
