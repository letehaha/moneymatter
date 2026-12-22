import { describe, expect, it } from '@jest/globals';

import { eachDay, findFirstNegativeDay, forecastDailyBalances } from './forecast-engine';

const today = '2026-03-10';

describe('forecastDailyBalances', () => {
  it('walks posted rows back from the anchor and adds pending items forward', () => {
    const days = eachDay({ from: '2026-03-08', to: '2026-03-13' });
    expect(days).toEqual(['2026-03-08', '2026-03-09', '2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13']);

    const balances = forecastDailyBalances({
      anchor: 10_000,
      today,
      days,
      posted: [
        { day: '2026-03-09', minor: -2_000 },
        { day: '2026-03-10', minor: 500 },
        { day: '2026-03-12', minor: -100 },
      ],
      pending: [
        { day: '2026-03-05', minor: -300 },
        { day: today, minor: -200 },
        { day: '2026-03-13', minor: 1_000 },
      ],
    });

    // Today = anchor minus the future-dated posted row; the overdue and today's pending land on tomorrow.
    expect(balances).toEqual([11_600, 9_600, 10_100, 9_600, 9_500, 10_500]);
  });

  it('counts pending items dated before a future `from` in the opening balance', () => {
    const balances = forecastDailyBalances({
      anchor: 1_000,
      today,
      days: ['2026-03-20', '2026-03-21'],
      posted: [],
      pending: [
        { day: '2026-03-01', minor: -100 },
        { day: '2026-03-15', minor: -200 },
        { day: '2026-03-21', minor: 50 },
        { day: '2026-03-25', minor: -999 },
      ],
    });
    expect(balances).toEqual([700, 750]);
  });
});

describe('findFirstNegativeDay', () => {
  const pending = [
    { day: '2026-03-12', minor: 100, id: 'income' },
    { day: '2026-03-12', minor: -400, id: 'small' },
    { day: '2026-03-12', minor: -700, id: 'large' },
    { day: '2026-03-14', minor: -5_000, id: 'later' },
  ];

  it('finds the first negative day after today and blames its largest expense', () => {
    expect(findFirstNegativeDay({ anchor: 500, today, until: '2026-03-20', posted: [], pending })).toEqual({
      day: '2026-03-12',
      balance: -500,
      cause: pending[2],
    });
    expect(findFirstNegativeDay({ anchor: 1_500, today, until: '2026-03-20', posted: [], pending })).toEqual({
      day: '2026-03-14',
      balance: -4_500,
      cause: pending[3],
    });
    expect(findFirstNegativeDay({ anchor: 1_500, today, until: '2026-03-13', posted: [], pending })).toBeNull();
    expect(findFirstNegativeDay({ anchor: 1_500, today, until: '2026-03-14', posted: [], pending })).toEqual({
      day: '2026-03-14',
      balance: -4_500,
      cause: pending[3],
    });

    const overdue = { day: '2026-03-09', minor: -150, id: 'overdue' };
    expect(findFirstNegativeDay({ anchor: 100, today, until: '2026-03-20', posted: [], pending: [overdue] })).toEqual({
      day: '2026-03-11',
      balance: -50,
      cause: overdue,
    });
    expect(
      findFirstNegativeDay({
        anchor: 100,
        today,
        until: '2026-03-20',
        posted: [],
        pending: [{ day: '2026-03-12', minor: -100, id: 'exact' }],
      }),
    ).toBeNull();
  });

  it('skips an account already negative today or pushed there only by posted rows', () => {
    expect(findFirstNegativeDay({ anchor: -1, today, until: '2026-03-20', posted: [], pending })).toBeNull();
    expect(
      findFirstNegativeDay({
        anchor: -100,
        today,
        until: '2026-03-20',
        posted: [{ day: '2026-03-11', minor: -200 }],
        pending: [],
      }),
    ).toBeNull();
  });

  it('skips a crossing without a pending expense and finds a later one that has it', () => {
    const later = { day: '2026-03-15', minor: -300, id: 'later' };
    // Today ends at 100; a posted row dated tomorrow takes the balance to -50.
    const params = { anchor: -50, today, until: '2026-03-20', posted: [{ day: '2026-03-11', minor: -150 }] };

    expect(
      findFirstNegativeDay({ ...params, pending: [{ day: '2026-03-13', minor: 250, id: 'payday' }, later] }),
    ).toEqual({ day: '2026-03-15', balance: -100, cause: later });
    expect(findFirstNegativeDay({ ...params, pending: [later] })).toBeNull();
  });
});
