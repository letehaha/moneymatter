import { Money } from '@common/types/money';
import { describe, expect, it } from '@jest/globals';

import { replayLoanHistory, replayLoanOutstanding } from './replay-loan-outstanding';

interface FakeLeg {
  time: string;
  /** Minor units the leg contributes, at the scale of the replay. */
  cents: number;
}

const replay = ({ legs, anchorDate, opening }: { legs: FakeLeg[]; anchorDate: string; opening: number }) =>
  replayLoanOutstanding({
    legs,
    anchorDate,
    openingBalance: Money.fromDecimal(opening / 100),
    decimals: 2,
    pickAmount: ({ leg }) => Money.fromDecimal(leg.cents / 100),
  }).map((point) => ({ date: point.date, cents: point.balance.toCents() }));

describe('replayLoanOutstanding', () => {
  it('emits a lone anchor point when there are no legs', () => {
    expect(replay({ legs: [], anchorDate: '2024-01-01', opening: -1000 })).toEqual([
      { date: '2024-01-01', cents: -1000 },
    ]);
  });

  it('groups multiple legs on the same UTC day into one cumulative point', () => {
    const legs: FakeLeg[] = [
      { time: '2024-01-10T09:00:00Z', cents: 10000 },
      { time: '2024-01-10T20:00:00Z', cents: 20000 },
    ];
    expect(replay({ legs, anchorDate: '2024-01-01', opening: -100000 })).toEqual([
      { date: '2024-01-01', cents: -100000 },
      { date: '2024-01-10', cents: -70000 },
    ]);
  });

  it('emits one point per distinct day in chronological order', () => {
    const legs: FakeLeg[] = [
      { time: '2024-02-01T00:00:00Z', cents: 30000 },
      { time: '2024-01-15T00:00:00Z', cents: 20000 },
    ];
    expect(replay({ legs, anchorDate: '2024-01-01', opening: -100000 })).toEqual([
      { date: '2024-01-01', cents: -100000 },
      { date: '2024-01-15', cents: -80000 },
      { date: '2024-02-01', cents: -50000 },
    ]);
  });

  it('folds a leg dated before the anchor onto the anchor day (no separate opening point)', () => {
    const legs: FakeLeg[] = [{ time: '2023-12-20T00:00:00Z', cents: 40000 }];
    expect(replay({ legs, anchorDate: '2024-01-01', opening: -100000 })).toEqual([
      { date: '2024-01-01', cents: -60000 },
    ]);
  });

  it('folds a same-day (anchor-boundary) leg into the anchor point', () => {
    const legs: FakeLeg[] = [{ time: '2024-01-01T12:00:00Z', cents: 25000 }];
    expect(replay({ legs, anchorDate: '2024-01-01', opening: -100000 })).toEqual([
      { date: '2024-01-01', cents: -75000 },
    ]);
  });

  it('floors an overpaying batch at zero instead of going into credit', () => {
    const legs: FakeLeg[] = [{ time: '2024-01-05T00:00:00Z', cents: 50000 }];
    expect(replay({ legs, anchorDate: '2024-01-01', opening: -10000 })).toEqual([
      { date: '2024-01-01', cents: -10000 },
      { date: '2024-01-05', cents: 0 },
    ]);
  });
});

const replay3 = ({ legs, opening }: { legs: FakeLeg[]; opening: Money }) =>
  replayLoanOutstanding({
    legs,
    anchorDate: '2024-01-01',
    openingBalance: opening,
    decimals: 3,
    pickAmount: ({ leg }) => Money.fromMinorUnits({ value: leg.cents, decimals: 3 }),
  }).map((point) => ({ date: point.date, balance: point.balance.toNumber() }));

describe('replayLoanOutstanding at 3 decimals', () => {
  it('adds the minor units of each leg at the currency decimals', () => {
    const legs: FakeLeg[] = [
      { time: '2024-01-10T09:00:00Z', cents: 10_125 },
      { time: '2024-01-10T20:00:00Z', cents: 1 },
    ];

    expect(replay3({ legs, opening: Money.fromDecimal(-1000.125) })).toEqual([
      { date: '2024-01-01', balance: -1000.125 },
      { date: '2024-01-10', balance: -989.999 },
    ]);
  });

  it('floors at zero when a 3-decimal payment overshoots', () => {
    const legs: FakeLeg[] = [{ time: '2024-01-05T00:00:00Z', cents: 500_000 }];

    expect(replay3({ legs, opening: Money.fromDecimal(-1.5) })).toEqual([
      { date: '2024-01-01', balance: -1.5 },
      { date: '2024-01-05', balance: 0 },
    ]);
  });
});

const replayHistory = ({
  legs,
  anchorDate,
  startDate,
  opening,
}: {
  legs: FakeLeg[];
  anchorDate: string;
  startDate: string;
  opening: number;
}) =>
  replayLoanHistory({
    legs,
    anchorDate,
    startDate,
    openingBalance: Money.fromDecimal(opening / 100),
    decimals: 2,
    pickAmount: ({ leg }) => Money.fromDecimal(leg.cents / 100),
  }).map((point) => ({ date: point.date, cents: point.balance.toCents() }));

describe('replayLoanHistory', () => {
  it('matches replayLoanOutstanding when there are no pre-anchor legs', () => {
    const legs: FakeLeg[] = [
      { time: '2024-03-01T10:00:00Z', cents: 1000 },
      { time: '2024-03-05T00:00:00Z', cents: 2000 },
    ];
    expect(replayHistory({ legs, anchorDate: '2024-03-01', startDate: '2024-01-01', opening: -100000 })).toEqual(
      replay({ legs, anchorDate: '2024-03-01', opening: -100000 }),
    );
  });

  it('rebuilds pre-anchor days backwards, folding legs on or before the start date onto it', () => {
    const legs: FakeLeg[] = [
      { time: '2023-12-15T00:00:00Z', cents: 5000 },
      { time: '2024-01-20T08:00:00Z', cents: 10000 },
      { time: '2024-01-20T21:00:00Z', cents: 2000 },
      { time: '2024-02-10T00:00:00Z', cents: 3000 },
      { time: '2024-03-05T00:00:00Z', cents: 1000 },
    ];
    expect(replayHistory({ legs, anchorDate: '2024-03-01', startDate: '2024-01-01', opening: -100000 })).toEqual([
      { date: '2024-01-01', cents: -115000 },
      { date: '2024-01-20', cents: -103000 },
      { date: '2024-02-10', cents: -100000 },
      { date: '2024-03-01', cents: -100000 },
      { date: '2024-03-05', cents: -99000 },
    ]);
  });

  it('emits no pre-anchor rows when the start date is on or after the anchor', () => {
    const legs: FakeLeg[] = [{ time: '2024-02-10T00:00:00Z', cents: 3000 }];
    expect(replayHistory({ legs, anchorDate: '2024-03-01', startDate: '2024-03-01', opening: -100000 })).toEqual([
      { date: '2024-03-01', cents: -100000 },
    ]);
  });
});
