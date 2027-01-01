import {
  ACCOUNT_CATEGORIES,
  type AccountModel,
  type BudgetPlanLineGroup,
  type BudgetPlanModel,
  type BudgetPlanPeriodViewLine,
  type BudgetPlanScheduled,
  type BudgetPlanScheduledItem,
  type BudgetPlanTrendPeriod,
} from '@bt/shared/types';
import { uk } from 'date-fns/locale';
import { describe, expect, it } from 'vitest';

import {
  aggregatePace,
  availableAfterAssign,
  availablePillClass,
  buildAssignmentPayload,
  carryHintOf,
  buildCreatePlanPayload,
  buildLayoutPayload,
  buildGoalPayload,
  buildPoolAssignPayload,
  cadenceLabel,
  fillInOrder,
  goalFundingItems,
  leftoverTakeBackItems,
  overspendingItems,
  poolCost,
  repeatLastMonthItems,
  defaultMove,
  moveAssignmentsPayload,
  moveRoom,
  movableLines,
  toAssignmentsPayload,
  undoAssignmentsPayload,
  defaultAssignmentScope,
  earliestValidPlanStart,
  formatPeriodLabel,
  formatPeriodShortLabel,
  type GoalEditorState,
  goalCaption,
  goalEditorFields,
  goalEditorStateFrom,
  goalPeekStats,
  goalPeriodUnit,
  goalStatusDisplay,
  goalSubtitle,
  goalSummary,
  goalTitle,
  groupLines,
  headerStats,
  isAttachableAccount,
  isPastPeriod,
  isValidCustomInterval,
  isValidPlanStart,
  layoutStateFrom,
  lineAverages,
  lineBarsOf,
  linePaceOf,
  PACE_TOLERANCE,
  paceCaptionNumbers,
  paceStateOf,
  panelPaceOf,
  lineIdsWithHistory,
  pickTakeBackLine,
  scheduledCoverage,
  safeToSpend,
  scheduledForLines,
  spentSummaryOf,
  setGoalFrequency,
  periodProgress,
  periodTransactionsQuery,
  periodSpend,
  spendingPace,
  trashDaysLeft,
  trashedPlansOf,
  trendPaddingStarts,
  trendBars,
  sumLineTotals,
  carriedShortfallCaption,
  carriedShortfallPeriods,
  overspentCarryIns,
  sumOverspent,
  takeBackCandidates,
  takeBackLimit,
  validateGoalEditor,
} from './helpers';

describe('formatPeriodLabel', () => {
  it('collapses the month and year when the period stays inside one month', () => {
    expect(formatPeriodLabel({ startDate: '2026-09-01', endDate: '2026-10-01' })).toBe('1 – 30 Sep 2026');
  });

  it('repeats the month when the period crosses one', () => {
    expect(formatPeriodLabel({ startDate: '2026-09-16', endDate: '2026-10-16' })).toBe('16 Sep – 15 Oct 2026');
  });

  it('repeats the year when the period crosses one', () => {
    expect(formatPeriodLabel({ startDate: '2026-12-28', endDate: '2027-01-11' })).toBe('28 Dec 2026 – 10 Jan 2027');
  });

  it('formats month names in the passed locale', () => {
    expect(formatPeriodLabel({ startDate: '2026-09-16', endDate: '2026-10-16', locale: uk })).toBe(
      '16 верес. – 15 жовт. 2026',
    );
  });
});

describe('periodTransactionsQuery', () => {
  it('ends on the last day inside the period', () => {
    expect(
      periodTransactionsQuery({
        period: { startDate: '2026-02-01', endDate: '2026-03-01' },
        categoryIds: ['food'],
        accountIds: ['cash'],
      }),
    ).toEqual({ categoryIds: ['food'], accountIds: ['cash'], start: '2026-02-01', end: '2026-02-28' });
  });
});

describe('formatPeriodShortLabel', () => {
  it('shows only the month and year for a whole calendar month', () => {
    expect(formatPeriodShortLabel({ startDate: '2026-10-01', endDate: '2026-11-01' })).toBe('Oct 2026');
  });

  it('keeps the days and drops the year for part of a month', () => {
    expect(formatPeriodShortLabel({ startDate: '2026-10-01', endDate: '2026-10-15' })).toBe('1 – 14 Oct');
  });

  it('repeats the month when the period crosses one', () => {
    expect(formatPeriodShortLabel({ startDate: '2026-09-16', endDate: '2026-10-16' })).toBe('16 Sep – 15 Oct');
  });

  it('formats month names in the passed locale', () => {
    expect(formatPeriodShortLabel({ startDate: '2026-10-01', endDate: '2026-11-01', locale: uk })).toBe('жовт. 2026');
  });
});

describe('buildCreatePlanPayload', () => {
  const custom = { unit: 'days' as const, every: 10 };
  const base = { name: 'Budget', accountIds: ['acc-1'], carryPolicy: 'floor' as const, withSuggestedLines: true };

  it('maps monthly to a one-month cadence anchored on the picked day', () => {
    expect(buildCreatePlanPayload({ ...base, preset: 'monthly', startsOn: new Date(2026, 8, 5) })).toEqual({
      ...base,
      type: 'category_caps',
      cadence: 'months',
      intervalN: 1,
      anchorDate: '2026-09-05',
    });
  });

  it('maps semi-monthly to the picked day plus a second day about half a month away', () => {
    expect(buildCreatePlanPayload({ ...base, preset: 'semiMonthly', startsOn: new Date(2026, 8, 3) })).toEqual({
      ...base,
      type: 'category_caps',
      cadence: 'semi_monthly',
      anchorDate: '2026-09-03',
      secondAnchorDay: 18,
    });
  });

  it('leaves the epoch to the backend for a past start date', () => {
    const payload = buildCreatePlanPayload({ ...base, preset: 'monthly', startsOn: new Date(2020, 7, 1) });
    expect(payload.anchorDate).toBe('2020-08-01');
    expect(payload).not.toHaveProperty('epochDate');
  });

  it('picks a semi-monthly day pair the backend accepts for every start day', () => {
    for (let day = 1; day <= 31; day++) {
      const payload = buildCreatePlanPayload({ ...base, preset: 'semiMonthly', startsOn: new Date(2026, 0, day) });
      const smaller = Math.min(day, payload.secondAnchorDay!);
      const larger = Math.max(day, payload.secondAnchorDay!);
      expect(larger - smaller, `day ${day}`).toBeGreaterThanOrEqual(10);
      expect(smaller + 28 - Math.min(larger, 28), `day ${day}`).toBeGreaterThanOrEqual(10);
    }
  });

  it('passes the suggested lines opt-out through', () => {
    expect(
      buildCreatePlanPayload({ ...base, withSuggestedLines: false, preset: 'monthly', startsOn: new Date(2026, 8, 5) }),
    ).toMatchObject({ withSuggestedLines: false });
  });

  it('maps custom to the picked unit and interval', () => {
    expect(buildCreatePlanPayload({ ...base, custom, preset: 'custom', startsOn: new Date(2026, 8, 5) })).toMatchObject(
      {
        cadence: 'days',
        intervalN: 10,
        anchorDate: '2026-09-05',
      },
    );
    expect(
      buildCreatePlanPayload({
        ...base,
        custom: { unit: 'months', every: 3 },
        preset: 'custom',
        startsOn: new Date(2026, 8, 5),
      }),
    ).toMatchObject({ cadence: 'months', intervalN: 3 });
  });

  it('maps biweekly and weekly to day cadences', () => {
    expect(buildCreatePlanPayload({ ...base, preset: 'biweekly', startsOn: new Date(2026, 8, 5) })).toMatchObject({
      cadence: 'days',
      intervalN: 14,
    });
    expect(buildCreatePlanPayload({ ...base, preset: 'weekly', startsOn: new Date(2026, 8, 5) })).toMatchObject({
      cadence: 'days',
      intervalN: 7,
    });
  });
});

describe('isValidPlanStart / earliestValidPlanStart', () => {
  it('accepts the 10 days of an every-10-days cycle ending today', () => {
    const custom = { unit: 'days' as const, every: 10 };
    const today = new Date(2026, 9, 15, 18);
    for (let day = 6; day <= 15; day++) {
      expect(
        isValidPlanStart({ preset: 'custom', custom, startsOn: new Date(2026, 9, day), today }),
        `day ${day}`,
      ).toBe(true);
    }
    expect(isValidPlanStart({ preset: 'custom', custom, startsOn: new Date(2026, 9, 5), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'custom', custom, today })).toEqual(new Date(2026, 9, 6));
  });

  it('accepts monthly starts whose next reset is after today', () => {
    const today = new Date(2026, 9, 15);
    expect(isValidPlanStart({ preset: 'monthly', startsOn: new Date(2026, 8, 16), today })).toBe(true);
    expect(isValidPlanStart({ preset: 'monthly', startsOn: new Date(2026, 8, 15), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'monthly', today })).toEqual(new Date(2026, 8, 16));
  });

  it('clamps a monthly reset from the 31st to the end of a shorter month', () => {
    expect(isValidPlanStart({ preset: 'monthly', startsOn: new Date(2026, 2, 31), today: new Date(2026, 3, 29) })).toBe(
      true,
    );
    expect(earliestValidPlanStart({ preset: 'monthly', today: new Date(2026, 3, 29) })).toEqual(new Date(2026, 2, 30));
    expect(isValidPlanStart({ preset: 'monthly', startsOn: new Date(2026, 2, 31), today: new Date(2026, 3, 30) })).toBe(
      false,
    );
    expect(earliestValidPlanStart({ preset: 'monthly', today: new Date(2026, 3, 30) })).toEqual(new Date(2026, 3, 1));
  });

  it('resets a first-half semi-monthly start on its second day of the same month', () => {
    const today = new Date(2026, 9, 28);
    expect(isValidPlanStart({ preset: 'semiMonthly', startsOn: new Date(2026, 9, 14), today })).toBe(true);
    expect(isValidPlanStart({ preset: 'semiMonthly', startsOn: new Date(2026, 9, 13), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'semiMonthly', today })).toEqual(new Date(2026, 9, 14));
  });

  it('resets a second-half semi-monthly start on its second day of the next month', () => {
    const today = new Date(2026, 9, 10);
    expect(isValidPlanStart({ preset: 'semiMonthly', startsOn: new Date(2026, 8, 25), today })).toBe(true);
    expect(isValidPlanStart({ preset: 'semiMonthly', startsOn: new Date(2026, 8, 24), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'semiMonthly', today })).toEqual(new Date(2026, 8, 25));
  });

  it('rejects a future start', () => {
    const today = new Date(2026, 9, 15, 23, 59);
    expect(isValidPlanStart({ preset: 'weekly', startsOn: new Date(2026, 9, 15), today })).toBe(true);
    expect(isValidPlanStart({ preset: 'weekly', startsOn: new Date(2026, 9, 16), today })).toBe(false);
  });

  it('clamps a first-half semi-monthly reset to the end of February', () => {
    const today = new Date(2027, 1, 28);
    expect(isValidPlanStart({ preset: 'semiMonthly', startsOn: new Date(2027, 1, 14), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'semiMonthly', today })).toEqual(new Date(2027, 1, 15));
  });

  it('accepts custom monthly starts whose reset is after today', () => {
    const custom = { unit: 'months' as const, every: 3 };
    const today = new Date(2026, 9, 15);
    expect(isValidPlanStart({ preset: 'custom', custom, startsOn: new Date(2026, 6, 16), today })).toBe(true);
    expect(isValidPlanStart({ preset: 'custom', custom, startsOn: new Date(2026, 6, 15), today })).toBe(false);
    expect(earliestValidPlanStart({ preset: 'custom', custom, today })).toEqual(new Date(2026, 6, 16));
  });

  it.each([
    { preset: 'weekly' as const, earliest: new Date(2026, 9, 9), tooEarly: new Date(2026, 9, 8) },
    { preset: 'biweekly' as const, earliest: new Date(2026, 9, 2), tooEarly: new Date(2026, 9, 1) },
  ])('limits a $preset start to the current cycle', ({ preset, earliest, tooEarly }) => {
    const today = new Date(2026, 9, 15);
    expect(isValidPlanStart({ preset, startsOn: earliest, today })).toBe(true);
    expect(isValidPlanStart({ preset, startsOn: tooEarly, today })).toBe(false);
    expect(earliestValidPlanStart({ preset, today })).toEqual(earliest);
  });

  it('ignores the time of day', () => {
    expect(
      isValidPlanStart({ preset: 'monthly', startsOn: new Date(2026, 9, 15, 23, 30), today: new Date(2026, 9, 15, 8) }),
    ).toBe(true);
  });
});

describe('isAttachableAccount', () => {
  const buildAccount = ({ share }: { share?: { isOwner: boolean } } = {}) =>
    ({ accountCategory: ACCOUNT_CATEGORIES.general, share }) as AccountModel;

  it('accepts own accounts and shares the user owns', () => {
    expect(isAttachableAccount({ account: buildAccount() })).toBe(true);
    expect(isAttachableAccount({ account: buildAccount({ share: { isOwner: true } }) })).toBe(true);
  });

  it('rejects accounts shared with the user by someone else', () => {
    expect(isAttachableAccount({ account: buildAccount({ share: { isOwner: false } }) })).toBe(false);
  });

  it('rejects categories a plan cannot attach', () => {
    expect(isAttachableAccount({ account: { accountCategory: ACCOUNT_CATEGORIES.loan } as AccountModel })).toBe(false);
  });
});

describe('trashDaysLeft', () => {
  it('counts down from the retention window by calendar day', () => {
    const now = new Date(2026, 9, 12, 9);
    expect(trashDaysLeft({ deletedAt: new Date(2026, 9, 12, 8).toISOString(), now })).toBe(30);
    expect(trashDaysLeft({ deletedAt: new Date(2026, 9, 10, 23).toISOString(), now })).toBe(28);
  });

  it('stops at zero once the window has passed', () => {
    expect(trashDaysLeft({ deletedAt: new Date(2026, 7, 1).toISOString(), now: new Date(2026, 9, 12) })).toBe(0);
  });
});

describe('trashedPlansOf', () => {
  it('keeps only deleted plans, most recently deleted first', () => {
    const plans = [
      { id: 'old', deletedAt: '2026-10-01T10:00:00.000Z' },
      { id: 'active', deletedAt: null },
      { id: 'recent', deletedAt: '2026-10-11T10:00:00.000Z' },
    ] as BudgetPlanModel[];

    expect(trashedPlansOf({ plans }).map((plan) => plan.id)).toEqual(['recent', 'old']);
    expect(plans.map((plan) => plan.id)).toEqual(['old', 'active', 'recent']);
  });

  it('returns nothing when no plan is deleted', () => {
    expect(trashedPlansOf({ plans: [{ id: 'active', deletedAt: null }] as BudgetPlanModel[] })).toEqual([]);
  });
});

describe('isValidCustomInterval', () => {
  it('accepts only whole intervals within the cadence limit', () => {
    expect(isValidCustomInterval({ unit: 'days', every: 366 })).toBe(true);
    expect(isValidCustomInterval({ unit: 'days', every: 367 })).toBe(false);
    expect(isValidCustomInterval({ unit: 'months', every: 12 })).toBe(true);
    expect(isValidCustomInterval({ unit: 'months', every: 13 })).toBe(false);
    expect(isValidCustomInterval({ unit: 'days', every: 0 })).toBe(false);
    expect(isValidCustomInterval({ unit: 'days', every: 1.5 })).toBe(false);
    expect(isValidCustomInterval({ unit: 'days', every: null })).toBe(false);
  });
});

describe('cadenceLabel', () => {
  it('names the four presets', () => {
    expect(cadenceLabel({ cadence: 'months', intervalN: 1 }).key).toBe('budgetPlans.cadence.monthly');
    expect(cadenceLabel({ cadence: 'semi_monthly', intervalN: 1 }).key).toBe('budgetPlans.cadence.semiMonthly');
    expect(cadenceLabel({ cadence: 'days', intervalN: 14 }).key).toBe('budgetPlans.cadence.biweekly');
    expect(cadenceLabel({ cadence: 'days', intervalN: 7 }).key).toBe('budgetPlans.cadence.weekly');
  });

  it('falls back to an interval-counted label', () => {
    expect(cadenceLabel({ cadence: 'days', intervalN: 10 })).toEqual({
      key: 'budgetPlans.cadence.everyNDays',
      params: { n: 10 },
    });
    expect(cadenceLabel({ cadence: 'months', intervalN: 3 })).toEqual({
      key: 'budgetPlans.cadence.everyNMonths',
      params: { n: 3 },
    });
  });
});

describe('periodSpend', () => {
  it('measures spent against spent plus what is left', () => {
    expect(periodSpend({ header: { totalActivity: -750, totalAvailable: 250 } })).toEqual({
      funded: 1000,
      percent: 75,
    });
  });

  it('reads as 100 percent when the period is overspent, with funded as spent minus the overspend', () => {
    expect(periodSpend({ header: { totalActivity: -500, totalAvailable: -40 } })).toEqual({
      funded: 460,
      percent: 100,
    });
  });

  it('ignores net-positive activity and never reports a negative funded amount', () => {
    expect(periodSpend({ header: { totalActivity: 30, totalAvailable: 200 } })).toEqual({ funded: 200, percent: 0 });
    expect(periodSpend({ header: { totalActivity: 0, totalAvailable: -50 } })).toEqual({ funded: 0, percent: 0 });
    expect(periodSpend({ header: { totalActivity: 0, totalAvailable: 0 } })).toEqual({ funded: 0, percent: 0 });
  });
});

describe('availablePillClass', () => {
  it('lets an underfunded goal outrank the sign of the amount', () => {
    expect(availablePillClass({ amount: 50, underfunded: true })).toContain('text-primary-text');
    expect(availablePillClass({ amount: 50, underfunded: true })).not.toContain('text-success-text');
  });

  it('tones by sign otherwise, with zero muted', () => {
    expect(availablePillClass({ amount: 50 })).toContain('text-success-text');
    expect(availablePillClass({ amount: -50 })).toContain('text-app-expense-color');
    expect(availablePillClass({ amount: 0 })).toContain('text-muted-foreground');
  });

  it('turns a positive amount amber when spending runs ahead of pace', () => {
    expect(availablePillClass({ amount: 50, ahead: true })).toContain('text-warning-text');
    expect(availablePillClass({ amount: 50, ahead: true })).not.toContain('text-success-text');
  });

  it('ignores ahead for zero, negative and underfunded amounts', () => {
    expect(availablePillClass({ amount: -50, ahead: true })).toContain('text-app-expense-color');
    expect(availablePillClass({ amount: -50, ahead: true })).not.toContain('text-warning-text');
    expect(availablePillClass({ amount: 0, ahead: true })).toContain('text-muted-foreground');
    expect(availablePillClass({ amount: 0, ahead: true })).not.toContain('text-warning-text');
    expect(availablePillClass({ amount: 50, underfunded: true, ahead: true })).toContain('text-primary-text');
    expect(availablePillClass({ amount: 50, underfunded: true, ahead: true })).not.toContain('text-warning-text');
  });

  it('keeps a positive amount green when not ahead', () => {
    expect(availablePillClass({ amount: 50, ahead: false })).not.toContain('text-warning-text');
  });
});

describe('carryHintOf', () => {
  it('hides when the line follows the plan and nothing overspent carried in', () => {
    expect(carryHintOf({ line: { carryPolicy: 'signed', carriedIn: 40 }, planCarryPolicy: 'signed' })).toBeNull();
    expect(carryHintOf({ line: { carryPolicy: 'floor', carriedIn: 0 }, planCarryPolicy: undefined })).toBeNull();
  });

  it('shows the line policy when it differs from the plan', () => {
    expect(carryHintOf({ line: { carryPolicy: 'none', carriedIn: 0 }, planCarryPolicy: 'signed' })).toEqual({
      differsFromPlan: true,
      carriedDeficit: 0,
    });
    expect(carryHintOf({ line: { carryPolicy: 'floor', carriedIn: 0 }, planCarryPolicy: 'signed' })).toEqual({
      differsFromPlan: true,
      carriedDeficit: 0,
    });
  });

  it('shows a carried-in deficit, with or without a differing policy', () => {
    expect(carryHintOf({ line: { carryPolicy: 'signed', carriedIn: -287.83 }, planCarryPolicy: 'signed' })).toEqual({
      differsFromPlan: false,
      carriedDeficit: 287.83,
    });
    expect(carryHintOf({ line: { carryPolicy: 'signed', carriedIn: -50 }, planCarryPolicy: 'floor' })).toEqual({
      differsFromPlan: true,
      carriedDeficit: 50,
    });
  });
});

describe('sumOverspent', () => {
  it('sums only the negative availables', () => {
    expect(sumOverspent({ lines: [{ available: -500 }, { available: 120 }, { available: -380 }] })).toEqual({
      total: -880,
      lineCount: 2,
    });
  });

  it('returns a zero total when nothing is overspent', () => {
    expect(sumOverspent({ lines: [{ available: 0 }, { available: 12 }] })).toEqual({ total: 0, lineCount: 0 });
  });
});

describe('overspentCarryIns', () => {
  it('keeps overspent lines that carried a shortfall in, the largest shortfall first', () => {
    const lines = [
      { lineId: 'carried-and-spent', available: -457.84, carriedIn: -7.84 },
      { lineId: 'carried-only', available: -439.32, carriedIn: -439.32 },
      { lineId: 'spent-only', available: -40, carriedIn: 0 },
      { lineId: 'covered', available: 12, carriedIn: -30 },
      { lineId: 'exactly-covered', available: 0, carriedIn: -30 },
      { lineId: 'positive-carry', available: -5, carriedIn: 20 },
    ];
    expect(overspentCarryIns({ lines }).map((line) => line.lineId)).toEqual(['carried-only', 'carried-and-spent']);
  });
});

describe('carriedShortfallPeriods', () => {
  const trendPeriod = ({
    periodId,
    startDate,
    endDate,
    lines,
  }: {
    periodId: string;
    startDate: string;
    endDate: string;
    lines: { lineId: string; assigned: number; activity: number; available: number }[];
  }) => ({ periodId, startDate, endDate, assigned: 0, activity: 0, carriedIn: 0, available: 0, lines });
  const periods = [
    trendPeriod({
      periodId: 'oct',
      startDate: '2026-10-01',
      endDate: '2026-11-01',
      lines: [
        { lineId: 'else', assigned: 0, activity: 0, available: 0 },
        { lineId: 'phone', assigned: 50, activity: -146.22, available: -96.22 },
      ],
    }),
    trendPeriod({
      periodId: 'nov',
      startDate: '2026-11-01',
      endDate: '2026-12-01',
      lines: [
        { lineId: 'else', assigned: 0, activity: -316.17, available: -316.17 },
        { lineId: 'phone', assigned: 113.14, activity: -16.92, available: 0 },
      ],
    }),
    trendPeriod({
      periodId: 'dec',
      startDate: '2026-12-01',
      endDate: '2027-01-01',
      lines: [
        { lineId: 'else', assigned: 0, activity: -123.15, available: -439.32 },
        { lineId: 'phone', assigned: 50, activity: -57.84, available: -7.84 },
      ],
    }),
    trendPeriod({ periodId: 'jan', startDate: '2027-01-01', endDate: '2027-02-01', lines: [] }),
  ];
  const idsOf = ({ lineId }: { lineId: string }) =>
    carriedShortfallPeriods({ periods, lineId, periodId: 'jan', decimals: 2 }).map((period) => period.periodId);

  it('walks back through every period that added to the shortfall', () => {
    expect(idsOf({ lineId: 'else' })).toEqual(['nov', 'dec']);
  });

  it('stops at a period that ended covered', () => {
    expect(idsOf({ lineId: 'phone' })).toEqual(['dec']);
  });

  it('skips a period that stayed overspent only by what it carried in', () => {
    const carriedThrough = [
      trendPeriod({
        periodId: 'a',
        startDate: '2026-10-01',
        endDate: '2026-11-01',
        lines: [{ lineId: 'x', assigned: 0, activity: -100, available: -100 }],
      }),
      trendPeriod({
        periodId: 'b',
        startDate: '2026-11-01',
        endDate: '2026-12-01',
        lines: [{ lineId: 'x', assigned: 40, activity: -10, available: -70 }],
      }),
      trendPeriod({ periodId: 'c', startDate: '2026-12-01', endDate: '2027-01-01', lines: [] }),
    ];
    expect(
      carriedShortfallPeriods({ periods: carriedThrough, lineId: 'x', periodId: 'c', decimals: 2 }).map(
        (period) => period.periodId,
      ),
    ).toEqual(['a']);
  });

  const walk = ({ lines }: { lines: { assigned: number; activity: number; available: number }[] }) =>
    carriedShortfallPeriods({
      periods: [
        ...lines.map((line, index) =>
          trendPeriod({
            periodId: `p${index}`,
            startDate: `2026-0${index + 1}-01`,
            endDate: `2026-0${index + 2}-01`,
            lines: [{ lineId: 'x', ...line }],
          }),
        ),
        trendPeriod({ periodId: 'now', startDate: '2026-09-01', endDate: '2026-10-01', lines: [] }),
      ],
      lineId: 'x',
      periodId: 'now',
      decimals: 2,
    }).map((period) => period.periodId);

  it('does not walk across a period that ended covered', () => {
    expect(
      walk({
        lines: [
          { assigned: 0, activity: -80, available: -80 },
          { assigned: 0, activity: -5, available: 0 },
          { assigned: 0, activity: -20, available: -25 },
        ],
      }),
    ).toEqual(['p2']);
  });

  it('reads a carry-in lost to float noise as none', () => {
    expect(
      walk({
        lines: [
          { assigned: 0, activity: -50, available: -50 },
          { assigned: 0.1, activity: -0.3, available: -0.2 },
        ],
      }),
    ).toEqual(['p1']);
  });

  it('gives nothing when the shortfall started before the fetched window', () => {
    expect(walk({ lines: [{ assigned: 0, activity: -10, available: -60 }] })).toEqual([]);
  });

  it('returns nothing when the period is not in the list', () => {
    expect(carriedShortfallPeriods({ periods, lineId: 'else', periodId: 'missing', decimals: 2 })).toEqual([]);
  });
});

describe('carriedShortfallCaption', () => {
  it('names one or two calendar months, writing a shared year once', () => {
    expect(carriedShortfallCaption({ periods: [{ startDate: '2026-12-01', endDate: '2027-01-01' }] })).toEqual({
      key: 'budgetPlans.tiles.carriedInOne',
      params: { period: 'Dec 2026' },
    });
    expect(
      carriedShortfallCaption({
        periods: [
          { startDate: '2026-11-01', endDate: '2026-12-01' },
          { startDate: '2026-12-01', endDate: '2027-01-01' },
        ],
      }),
    ).toEqual({ key: 'budgetPlans.tiles.carriedInTwo', params: { first: 'Nov', last: 'Dec 2026' } });
    expect(
      carriedShortfallCaption({
        periods: [
          { startDate: '2026-12-01', endDate: '2027-01-01' },
          { startDate: '2027-01-01', endDate: '2027-02-01' },
        ],
      }),
    ).toEqual({ key: 'budgetPlans.tiles.carriedInTwo', params: { first: 'Dec 2026', last: 'Jan 2027' } });
  });

  it('reads three or more periods as a range, and other cadences by their date range', () => {
    expect(
      carriedShortfallCaption({
        periods: [
          { startDate: '2026-09-01', endDate: '2026-10-01' },
          { startDate: '2026-10-01', endDate: '2026-11-01' },
          { startDate: '2026-12-01', endDate: '2027-01-01' },
        ],
      }),
    ).toEqual({ key: 'budgetPlans.tiles.carriedInRange', params: { first: 'Sep', last: 'Dec 2026' } });
    expect(carriedShortfallCaption({ periods: [{ startDate: '2026-12-07', endDate: '2026-12-14' }] })).toEqual({
      key: 'budgetPlans.tiles.carriedInOne',
      params: { period: '7 – 13 Dec 2026' },
    });
    expect(carriedShortfallCaption({ periods: [{ startDate: '2026-12-01', endDate: '2026-12-16' }] })).toEqual({
      key: 'budgetPlans.tiles.carriedInOne',
      params: { period: '1 – 15 Dec 2026' },
    });
  });

  it('returns null without periods', () => {
    expect(carriedShortfallCaption({ periods: [] })).toBeNull();
  });
});

describe('buildAssignmentPayload', () => {
  const baseline = {
    assigned: 100,
    assignedSource: 'baseline' as const,
    carryPolicy: 'floor' as const,
    autoCover: false,
  };
  const override = { ...baseline, assignedSource: 'override' as const };

  it('sends auto-cover alone when only it changed, in either direction, and nothing when it did not', () => {
    const unchanged = { line: baseline, amount: 100, scope: 'from_here' as const, carryPolicy: 'floor' as const };
    const switchedOn = { ...unchanged, line: { ...baseline, autoCover: true } };

    expect(buildAssignmentPayload({ ...unchanged, autoCover: true })).toEqual({ scope: 'from_here', autoCover: true });
    expect(buildAssignmentPayload({ ...unchanged, autoCover: false })).toBeNull();
    expect(buildAssignmentPayload({ ...switchedOn, autoCover: false })).toEqual({
      scope: 'from_here',
      autoCover: false,
    });
    expect(buildAssignmentPayload(switchedOn)).toBeNull();
  });

  it('returns null when nothing changed', () => {
    expect(
      buildAssignmentPayload({ line: baseline, amount: 100, scope: 'from_here', carryPolicy: 'floor' }),
    ).toBeNull();
  });

  it('returns null for an unchanged baseline amount scoped to this period', () => {
    expect(
      buildAssignmentPayload({ line: baseline, amount: 100, scope: 'this_period', carryPolicy: 'floor' }),
    ).toBeNull();
  });

  it('sends an unchanged override amount to promote it to the baseline', () => {
    expect(buildAssignmentPayload({ line: override, amount: 100, scope: 'from_here', carryPolicy: 'floor' })).toEqual({
      scope: 'from_here',
      amount: 100,
    });
  });

  it('sends only the carry policy when only it changed', () => {
    expect(buildAssignmentPayload({ line: baseline, amount: 100, scope: 'from_here', carryPolicy: 'signed' })).toEqual({
      scope: 'from_here',
      carryPolicy: 'signed',
    });
  });

  it('assigns 0 when the amount is cleared', () => {
    expect(buildAssignmentPayload({ line: baseline, amount: null, scope: 'from_here', carryPolicy: 'floor' })).toEqual({
      scope: 'from_here',
      amount: 0,
    });
  });
});

describe('defaultAssignmentScope', () => {
  it('keeps an override scoped to its period and everything else from here on', () => {
    expect(defaultAssignmentScope({ line: { assignedSource: 'override' } })).toBe('this_period');
    expect(defaultAssignmentScope({ line: { assignedSource: 'baseline' } })).toBe('from_here');
    expect(defaultAssignmentScope({ line: { assignedSource: 'none' } })).toBe('from_here');
  });
});

describe('lineBarsOf', () => {
  const line = ({ carriedIn = 0, assigned = 0, activity = 0 }) => ({
    carriedIn,
    assigned,
    activity,
    available: carriedIn + assigned + activity,
  });

  it('shows an empty bar when nothing is funded or spent', () => {
    expect(lineBarsOf({ line: line({}) })).toEqual({
      carried: 0,
      assigned: 0,
      spendPercent: 0,
      deficitPercent: 0,
      overspentFundedPercent: 0,
      carriedSpentPercent: 0,
      assignedSpentPercent: 0,
      isOverspent: false,
    });
  });

  it('counts an auto-cover amount in the assigned part of the bar', () => {
    const covered = { carriedIn: 100, assigned: 300, autoAssigned: 200, activity: -600, available: 0 };

    expect(lineBarsOf({ line: covered })).toMatchObject({ carried: 100, assigned: 500, isOverspent: false });
  });

  it('splits an overspent bar into its funded share and the excess', () => {
    expect(lineBarsOf({ line: line({ assigned: 20, activity: -80 }) }).overspentFundedPercent).toBe(25);
    expect(lineBarsOf({ line: line({ activity: -30 }) }).overspentFundedPercent).toBe(0);
    expect(lineBarsOf({ line: line({ assigned: 100, activity: -40 }) }).overspentFundedPercent).toBe(100);
  });

  it('sizes the excess by the deficit, not by spend, when a deficit is carried in', () => {
    expect(
      lineBarsOf({ line: line({ carriedIn: -100, assigned: 100, activity: -50 }) }).overspentFundedPercent,
    ).toBeCloseTo(66.67, 2);
    expect(lineBarsOf({ line: line({ carriedIn: -100, assigned: 40 }) }).overspentFundedPercent).toBe(40);
  });

  it('measures spend against carried-in plus assigned', () => {
    expect(lineBarsOf({ line: line({ carriedIn: 50, assigned: 150, activity: -50 }) })).toMatchObject({
      carried: 50,
      assigned: 150,
      spendPercent: 25,
      isOverspent: false,
    });
  });

  it('spends the carried-in capsule before the assigned one', () => {
    expect(lineBarsOf({ line: line({ carriedIn: 40, assigned: 100, activity: -20 }) })).toMatchObject({
      carriedSpentPercent: 50,
      assignedSpentPercent: 0,
    });
    expect(lineBarsOf({ line: line({ carriedIn: 40, assigned: 100, activity: -90 }) })).toMatchObject({
      carriedSpentPercent: 100,
      assignedSpentPercent: 50,
    });
  });

  it('treats a negative carry-in as nothing funded from the past', () => {
    expect(lineBarsOf({ line: line({ carriedIn: -100, assigned: 100, activity: -50 }) })).toMatchObject({
      carried: 0,
      assigned: 100,
      spendPercent: 0,
      assignedSpentPercent: 50,
      isOverspent: true,
    });
  });

  it('clamps at 100% and flags the line once it is overspent', () => {
    expect(lineBarsOf({ line: line({ assigned: 100, activity: -150 }) })).toMatchObject({
      spendPercent: 100,
      assignedSpentPercent: 100,
      isOverspent: true,
    });
  });

  it('fills the whole track when spending happens with nothing funded', () => {
    expect(lineBarsOf({ line: line({ activity: -30 }) })).toMatchObject({ spendPercent: 100, isOverspent: true });
  });

  it("counts a carried-in deficit as used, ahead of this period's spend", () => {
    const bars = lineBarsOf({ line: line({ carriedIn: -100, assigned: 150, activity: -40 }) });
    expect(bars.isOverspent).toBe(false);
    expect(bars.deficitPercent).toBeCloseTo(66.67, 2);
    expect(bars.spendPercent).toBeCloseTo(26.67, 2);
  });

  it('lets income on the line pay down a carried-in deficit', () => {
    expect(lineBarsOf({ line: line({ carriedIn: -100, assigned: 200, activity: 30 }) })).toMatchObject({
      deficitPercent: 35,
      spendPercent: 0,
    });
  });

  it('ignores income on the line', () => {
    expect(lineBarsOf({ line: line({ assigned: 100, activity: 40 }) }).spendPercent).toBe(0);
  });
});

describe('spentSummaryOf', () => {
  const line = ({ carriedIn = 0, assigned = 0, activity = 0 }) => ({
    carriedIn,
    assigned,
    activity,
    available: carriedIn + assigned + activity,
  });

  it('counts an auto-cover amount as funded', () => {
    const covered = { carriedIn: 0, assigned: 300, autoAssigned: 200, activity: -500, available: 0 };

    expect(spentSummaryOf({ line: covered })).toEqual({ kind: 'used', used: 500, funded: 500, percent: '100' });
  });

  it('reports the used share of the funded amount', () => {
    expect(spentSummaryOf({ line: line({ carriedIn: 80, assigned: 500, activity: -441.76 }) })).toEqual({
      kind: 'used',
      used: 441.76,
      funded: 580,
      percent: '76',
    });
    expect(spentSummaryOf({ line: line({ assigned: 550 }) })).toMatchObject({ kind: 'used', percent: '0' });
    expect(spentSummaryOf({ line: line({ assigned: 100, activity: -100 }) })).toMatchObject({ percent: '100' });
  });

  it('counts a carried-in deficit as used', () => {
    expect(spentSummaryOf({ line: line({ carriedIn: -100, assigned: 150, activity: -40 }) })).toEqual({
      kind: 'used',
      used: 140,
      funded: 150,
      percent: '93',
    });
    expect(spentSummaryOf({ line: line({ carriedIn: -100, assigned: 200, activity: 30 }) })).toMatchObject({
      used: 70,
      percent: '35',
    });
  });

  it('reads 100% once nothing is available, despite float drift in the deficit sum', () => {
    expect(spentSummaryOf({ line: { carriedIn: -0.1, assigned: 0.8, activity: -0.7, available: 0 } })).toMatchObject({
      kind: 'used',
      percent: '100',
    });
  });

  it('never rounds a partly spent line to 0% or 100%', () => {
    expect(spentSummaryOf({ line: line({ assigned: 960, activity: -1 }) })).toMatchObject({ percent: '<1' });
    expect(spentSummaryOf({ line: line({ assigned: 1000, activity: -999 }) })).toMatchObject({ percent: '99' });
  });

  it('reports the overspend by the negative available amount', () => {
    expect(spentSummaryOf({ line: line({ assigned: 20, activity: -50 }) })).toEqual({
      kind: 'overspent',
      used: 50,
      funded: 20,
      overBy: 30,
    });
    expect(spentSummaryOf({ line: line({ carriedIn: -100, assigned: 100, activity: -50 }) })).toEqual({
      kind: 'overspent',
      used: 150,
      funded: 100,
      overBy: 50,
    });
  });

  it('reports spending on a line with nothing funded as overspent', () => {
    expect(spentSummaryOf({ line: line({ activity: -30 }) })).toEqual({
      kind: 'overspent',
      used: 30,
      funded: 0,
      overBy: 30,
    });
  });

  it('flags a line with nothing funded and nothing owed', () => {
    expect(spentSummaryOf({ line: line({}) })).toEqual({ kind: 'unfunded' });
    expect(spentSummaryOf({ line: line({ activity: 40 }) })).toEqual({ kind: 'unfunded' });
  });
});

describe('lineIdsWithHistory', () => {
  const periods = [
    { startDate: '2026-08-01', isCurrent: false },
    { startDate: '2026-09-01', isCurrent: true },
  ];

  it('keeps only lines that started before the current period', () => {
    const lines = [
      { id: 'past', activeFrom: '2026-08-01' },
      { id: 'current', activeFrom: '2026-09-01' },
    ];
    expect(lineIdsWithHistory({ lines, periods })).toEqual(new Set(['past']));
  });

  it('treats every line as having history when no period is current', () => {
    const lines = [{ id: 'line', activeFrom: '2026-09-01' }];
    expect(lineIdsWithHistory({ lines, periods: [{ startDate: '2026-09-01', isCurrent: false }] })).toEqual(
      new Set(['line']),
    );
  });
});

describe('buildPoolAssignPayload', () => {
  const baseline = {
    assigned: 100.1,
    autoAssigned: 0,
    assignedSource: 'baseline' as const,
    carryPolicy: 'floor' as const,
    autoCover: false,
  };

  it('takes an auto-cover amount over as typed money, so available rises by the whole amount', () => {
    const covered = { ...baseline, assigned: 100, autoAssigned: 50, autoCover: true };

    expect(buildPoolAssignPayload({ line: covered, amount: 20, decimals: 2 })).toEqual({
      scope: 'this_period',
      amount: 170,
    });
  });

  it.each(['baseline', 'override'] as const)('adds the amount to a %s line for this period only', (assignedSource) => {
    expect(buildPoolAssignPayload({ line: { ...baseline, assignedSource }, amount: 0.2, decimals: 2 })).toEqual({
      scope: 'this_period',
      amount: 100.3,
    });
  });

  it.each([null, 0, -10])('returns null for amount %s', (amount) => {
    expect(buildPoolAssignPayload({ line: baseline, amount, decimals: 2 })).toBeNull();
  });

  it.each<[number, number, number, number]>([
    [3, 10.125, 0.25, 10.375],
    [0, 1500, 250, 1750],
  ])('adds at %d base currency decimals: %d + %d = %d', (decimals, assigned, amount, expected) => {
    expect(buildPoolAssignPayload({ line: { ...baseline, assigned }, amount, decimals })).toEqual({
      scope: 'this_period',
      amount: expected,
    });
  });
});

describe('pickTakeBackLine', () => {
  it('picks the line that can give back the most, the first one on a tie', () => {
    const lines = [
      { lineId: 'small', available: 20, poolAssigned: 50 },
      { lineId: 'first', available: 80, poolAssigned: 100 },
      { lineId: 'tie', available: 120, poolAssigned: 80 },
    ];
    expect(pickTakeBackLine({ lines })?.lineId).toBe('first');
  });

  it('ranks by what the pool counts, not by available alone', () => {
    const lines = [
      { lineId: 'carried', available: 500, poolAssigned: 20 },
      { lineId: 'assigned', available: 150, poolAssigned: 150 },
      { lineId: 'overspent', available: -40, poolAssigned: 300 },
    ];
    expect(pickTakeBackLine({ lines })?.lineId).toBe('assigned');
  });

  it('returns undefined for no lines', () => {
    expect(pickTakeBackLine({ lines: [] })).toBeUndefined();
  });
});

describe('takeBackCandidates', () => {
  it('keeps the lines whose assigned the pool counts', () => {
    const line = { available: 0, autoCover: false };
    const lines = [
      { ...line, lineId: 'unassigned', poolAssigned: 0 },
      { ...line, lineId: 'baseline-set-here', poolAssigned: 100 },
      { ...line, lineId: 'override', poolAssigned: 50, available: -10 },
      { ...line, lineId: 'recurring-future', poolAssigned: 0 },
      { ...line, lineId: 'auto-covered', poolAssigned: 100, autoCover: true },
      { ...line, lineId: 'auto-cover-with-money-left', poolAssigned: 100, available: 40, autoCover: true },
    ];
    expect(takeBackCandidates({ lines }).map((entry) => entry.lineId)).toEqual([
      'baseline-set-here',
      'override',
      'auto-cover-with-money-left',
    ]);
  });

  it('returns nothing when the pool counts no assigned money', () => {
    expect(takeBackCandidates({ lines: [{ poolAssigned: 0, available: 50, autoCover: false }] })).toEqual([]);
  });
});

describe('takeBackLimit', () => {
  it('is everything the pool counts on a line without auto-cover', () => {
    expect(takeBackLimit({ line: { poolAssigned: 100, available: 40, autoCover: false } })).toBe(100);
  });

  it('stops at what an auto-covered line has left', () => {
    expect(takeBackLimit({ line: { poolAssigned: 100, available: 40, autoCover: true } })).toBe(40);
    expect(takeBackLimit({ line: { poolAssigned: 30, available: 40, autoCover: true } })).toBe(30);
    expect(takeBackLimit({ line: { poolAssigned: 100, available: 0, autoCover: true } })).toBe(0);
  });
});

describe('periodProgress', () => {
  const period = { startDate: '2026-09-01', endDate: '2026-10-01' };

  it('counts today as elapsed and clamps to the period', () => {
    expect(periodProgress({ ...period, now: new Date(2026, 8, 27) })).toEqual({ day: 27, totalDays: 30, daysLeft: 3 });
    expect(periodProgress({ ...period, now: new Date(2026, 7, 20) })).toEqual({ day: 0, totalDays: 30, daysLeft: 30 });
    expect(periodProgress({ ...period, now: new Date(2026, 9, 5) })).toEqual({ day: 30, totalDays: 30, daysLeft: 0 });
  });
});

describe('spendingPace', () => {
  const period = { startDate: '2026-09-01', endDate: '2026-10-01' };

  it('measures spent against carried-in plus assigned and counts today as elapsed', () => {
    const pace = spendingPace({
      ...period,
      activity: -300,
      carriedIn: 200,
      assigned: 800,
      now: new Date(2026, 8, 23, 15),
    });
    expect(pace).toMatchObject({ spent: 300, total: 1000, spentPercent: 30, daysLeft: 7 });
    expect(pace.elapsedPercent).toBeCloseTo((23 / 30) * 100);
  });

  it('counts an auto-cover amount as funded', () => {
    const pace = spendingPace({ ...period, activity: -500, carriedIn: 0, assigned: 300, autoAssigned: 200 });

    expect(pace).toMatchObject({ total: 500, spentPercent: 100 });
  });

  it('ignores income when counting spent', () => {
    expect(spendingPace({ ...period, activity: 50, carriedIn: 0, assigned: 100 }).spent).toBe(0);
  });

  it('counts a negative carry-in as 0, matching the spend segment of the row bar', () => {
    const figures = { activity: -50, carriedIn: -40, assigned: 100 };
    const pace = spendingPace({ ...period, ...figures });
    expect(pace).toMatchObject({ total: 100, spentPercent: 50 });
    const bars = lineBarsOf({ line: { ...figures, available: 10 } });
    expect(bars.spendPercent).toBe(pace.spentPercent);
  });

  it('reports full spend when there is no money to spend but something was spent', () => {
    const now = new Date(2026, 8, 10);
    expect(spendingPace({ ...period, activity: -20, carriedIn: 0, assigned: 0, now }).spentPercent).toBe(100);
    expect(spendingPace({ ...period, activity: 0, carriedIn: 0, assigned: 0, now }).spentPercent).toBe(0);
  });

  it('shows nothing elapsed for a period that has not started', () => {
    const pace = spendingPace({ ...period, activity: 0, carriedIn: 0, assigned: 100, now: new Date(2026, 7, 20) });
    expect(pace).toMatchObject({ elapsedPercent: 0, daysLeft: 30 });
  });

  it('caps elapsed at the end of the period', () => {
    const pace = spendingPace({ ...period, activity: 0, carriedIn: 0, assigned: 100, now: new Date(2026, 9, 5) });
    expect(pace).toMatchObject({ elapsedPercent: 100, daysLeft: 0 });
  });
});

describe('trendBars', () => {
  const trendPeriod = ({
    assigned,
    activity,
    lines = [],
  }: {
    assigned: number;
    activity: number;
    lines?: BudgetPlanTrendPeriod['lines'];
  }): BudgetPlanTrendPeriod => ({
    periodId: 'p',
    startDate: '2026-09-01',
    endDate: '2026-10-01',
    assigned,
    activity,
    carriedIn: 0,
    available: 0,
    lines,
  });

  it('puts assigned and spent on one scale when assigned varies between periods', () => {
    const { bars } = trendBars({
      periods: [
        trendPeriod({ assigned: 200, activity: -100 }),
        trendPeriod({ assigned: 400, activity: -300 }),
        trendPeriod({ assigned: 100, activity: -50 }),
      ],
      lineIds: [],
    });
    expect(bars.map((bar) => bar.assignedPercent)).toEqual([50, 100, 25]);
    expect(bars.map((bar) => bar.withinPercent)).toEqual([25, 75, 12.5]);
    expect(bars.map((bar) => bar.over)).toEqual([0, 0, 0]);
  });

  const line = ({ assigned, activity, available }: { assigned: number; activity: number; available: number }) => [
    { lineId: 'food', assigned, activity, available },
  ];

  it('splits overspending into an over part that sets the scale', () => {
    const { bars } = trendBars({
      periods: [
        trendPeriod({ assigned: 300, activity: -400, lines: line({ assigned: 300, activity: -400, available: -100 }) }),
        trendPeriod({ assigned: 0, activity: -100, lines: line({ assigned: 0, activity: -100, available: -100 }) }),
      ],
      lineIds: [],
    });
    expect(bars[0]).toMatchObject({ over: 100, assignedPercent: 75, withinPercent: 75, overPercent: 25 });
    expect(bars[1]).toMatchObject({ over: 100, assignedPercent: 0, withinPercent: 0, overPercent: 25 });
  });

  it('has no over when carried-in money covers spending above assigned', () => {
    const { bars } = trendBars({
      periods: [
        trendPeriod({ assigned: 100, activity: -200, lines: line({ assigned: 100, activity: -200, available: 0 }) }),
      ],
      lineIds: [],
    });
    expect(bars[0]).toMatchObject({ over: 0, assignedPercent: 50, withinPercent: 100, overPercent: 0 });
  });

  it('caps over at the spending of the period, so a carried-in deficit alone is not over', () => {
    const { bars } = trendBars({
      periods: [
        trendPeriod({ assigned: 0, activity: 0, lines: line({ assigned: 0, activity: 0, available: -40 }) }),
        trendPeriod({ assigned: 0, activity: -10, lines: line({ assigned: 0, activity: -10, available: -50 }) }),
      ],
      lineIds: [],
    });
    expect(bars.map((bar) => bar.over)).toEqual([0, 10]);
  });

  it('counts income as no spend and has no heights when everything is 0', () => {
    const result = trendBars({
      periods: [trendPeriod({ assigned: 0, activity: 40 }), trendPeriod({ assigned: 0, activity: 0 })],
      lineIds: [],
    });
    expect(result.bars.map((bar) => [bar.spent, bar.assignedPercent, bar.withinPercent])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
    ]);
    expect(result).toMatchObject({ usedPercent: null, averageUsedPercent: null });
  });

  it('sums the selected lines, ignores the rest and treats a period without the line as 0', () => {
    const lines = [
      { lineId: 'food', assigned: 100, activity: -80, available: 20 },
      { lineId: 'fun', assigned: 50, activity: -10, available: 40 },
      { lineId: 'rent', assigned: 300, activity: -100, available: 200 },
    ];
    const { bars } = trendBars({
      periods: [trendPeriod({ assigned: 600, activity: 0 }), trendPeriod({ assigned: 500, activity: -200, lines })],
      lineIds: ['food', 'fun'],
    });
    expect(bars.map(({ assigned, spent }) => ({ assigned, spent }))).toEqual([
      { assigned: 0, spent: 0 },
      { assigned: 150, spent: 90 },
    ]);
  });

  it('reports the current period usage and the usage across the earlier funded periods', () => {
    const result = trendBars({
      periods: [
        trendPeriod({ assigned: 0, activity: 0 }),
        trendPeriod({ assigned: 100, activity: -50 }),
        trendPeriod({ assigned: 300, activity: -250 }),
        trendPeriod({ assigned: 200, activity: -50 }),
      ],
      lineIds: [],
    });
    expect(result).toMatchObject({ usedPercent: 25, averageUsedPercent: 75 });
  });

  it('takes over from each overspent line, limited to the selected lines', () => {
    const lines = [
      { lineId: 'food', assigned: 100, activity: -80, available: 20 },
      { lineId: 'fun', assigned: 50, activity: -55, available: -5 },
      { lineId: 'rent', assigned: 300, activity: -400, available: -100 },
    ];
    const period = trendPeriod({ assigned: 450, activity: -535, lines });
    expect(trendBars({ periods: [period], lineIds: [] }).bars[0]!.over).toBe(105);
    expect(trendBars({ periods: [period], lineIds: ['food', 'fun'] }).bars[0]!.over).toBe(5);
    expect(trendBars({ periods: [period], lineIds: ['food'] }).bars[0]!.over).toBe(0);
  });

  it('treats negative assigned as nothing assigned', () => {
    const result = trendBars({
      periods: [
        trendPeriod({ assigned: -50, activity: -50 }),
        trendPeriod({ assigned: 100, activity: 0 }),
        trendPeriod({ assigned: 0, activity: -30 }),
      ],
      lineIds: [],
    });
    expect(result.bars[0]).toMatchObject({ assigned: -50, assignedPercent: 0, withinPercent: 50 });
    expect(result).toMatchObject({ usedPercent: null, averageUsedPercent: 50 });
  });

  it('averages only the 5 periods before the current one', () => {
    const periods = [1000, 100, 100, 100, 100, 100, 100].map((spent) =>
      trendPeriod({ assigned: 100, activity: -spent }),
    );
    expect(trendBars({ periods, lineIds: [] }).averageUsedPercent).toBe(100);
  });

  it('has no bars or usage without periods', () => {
    expect(trendBars({ periods: [], lineIds: [] })).toEqual({ bars: [], usedPercent: null, averageUsedPercent: null });
  });

  it('has no average for a single period', () => {
    expect(trendBars({ periods: [trendPeriod({ assigned: 80, activity: -20 })], lineIds: [] })).toMatchObject({
      usedPercent: 25,
      averageUsedPercent: null,
    });
  });
});

describe('lineAverages', () => {
  const period = ({ lines }: { lines: BudgetPlanTrendPeriod['lines'] }): BudgetPlanTrendPeriod => ({
    periodId: 'p',
    startDate: '2026-09-01',
    endDate: '2026-10-01',
    assigned: 0,
    activity: 0,
    carriedIn: 0,
    available: 0,
    lines,
  });
  const food = ({ assigned, activity }: { assigned: number; activity: number }) =>
    period({ lines: [{ lineId: 'food', assigned, activity, available: assigned + activity }] });

  it('takes last from the period before the viewed one and averages the earlier periods without it', () => {
    const result = lineAverages({
      periods: [
        food({ assigned: 100, activity: -90 }),
        food({ assigned: 200, activity: -120 }),
        food({ assigned: 300, activity: -1000 }),
      ],
      lineId: 'food',
      decimals: 2,
    });
    expect(result).toEqual({
      periodCount: 2,
      lastAssigned: 200,
      lastSpent: 120,
      avgAssigned: 150,
      avgSpent: 105,
    });
  });

  it('counts income as no spend and rounds the averages to the currency decimals', () => {
    const result = lineAverages({
      periods: [
        food({ assigned: 10, activity: 5 }),
        food({ assigned: 10, activity: -10 }),
        food({ assigned: 10.01, activity: -10.01 }),
        food({ assigned: 0, activity: 0 }),
      ],
      lineId: 'food',
      decimals: 2,
    });
    expect(result).toMatchObject({ periodCount: 3, avgAssigned: 10, avgSpent: 6.67 });
  });

  it('skips periods the line was not in yet', () => {
    const result = lineAverages({
      periods: [period({ lines: [] }), food({ assigned: 50, activity: -20 }), food({ assigned: 0, activity: 0 })],
      lineId: 'food',
      decimals: 2,
    });
    expect(result).toMatchObject({ periodCount: 1, avgAssigned: 50, avgSpent: 20 });
  });

  it('uses at most the last 12 earlier periods', () => {
    const periods = [1000, ...Array.from({ length: 12 }, () => 100), 0].map((assigned) =>
      food({ assigned, activity: 0 }),
    );
    expect(lineAverages({ periods, lineId: 'food', decimals: 2 })).toMatchObject({
      periodCount: 12,
      avgAssigned: 100,
    });
  });

  it('is null without an earlier period that has the line', () => {
    expect(lineAverages({ periods: [food({ assigned: 10, activity: 0 })], lineId: 'food', decimals: 2 })).toBeNull();
    expect(
      lineAverages({
        periods: [period({ lines: [] }), food({ assigned: 10, activity: 0 })],
        lineId: 'food',
        decimals: 2,
      }),
    ).toBeNull();
  });
});

describe('scheduledCoverage', () => {
  const bill = ({ id, date, amount }: { id: string; date: string; amount: number }) => ({ id, date, amount });

  it('covers every bill when available is enough', () => {
    const items = [
      bill({ id: 'a', date: '2026-09-10', amount: -40 }),
      bill({ id: 'b', date: '2026-09-12', amount: -60 }),
    ];
    const result = scheduledCoverage({ items, available: 100, decimals: 2 });
    expect(result.short).toBe(0);
    expect(result.bills.map(({ status, short }) => ({ status, short }))).toEqual([
      { status: 'covered', short: 0 },
      { status: 'covered', short: 0 },
    ]);
  });

  it('pays bills in date order, leaving one partly covered and the rest not covered', () => {
    const items = [
      bill({ id: 'late', date: '2026-09-20', amount: -30 }),
      bill({ id: 'early', date: '2026-09-05', amount: -0.3 }),
      bill({ id: 'mid', date: '2026-09-10', amount: -0.2 }),
    ];
    const result = scheduledCoverage({ items, available: 0.4, decimals: 2 });
    expect(result.bills.map(({ item, status, short }) => ({ id: item.id, status, short }))).toEqual([
      { id: 'early', status: 'covered', short: 0 },
      { id: 'mid', status: 'short', short: 0.1 },
      { id: 'late', status: 'short', short: 30 },
    ]);
    expect(result.short).toBe(30.1);
  });

  it('leaves every outflow fully short and adds the deficit to the total when available is negative', () => {
    const items = [
      bill({ id: 'a', date: '2026-09-10', amount: -40 }),
      bill({ id: 'b', date: '2026-09-12', amount: -60 }),
    ];
    const result = scheduledCoverage({ items, available: -25, decimals: 2 });
    expect(result.bills.map(({ status, short }) => ({ status, short }))).toEqual([
      { status: 'short', short: 40 },
      { status: 'short', short: 60 },
    ]);
    expect(result.short).toBe(125);
  });

  it('has nothing short without items', () => {
    expect(scheduledCoverage({ items: [], available: 50, decimals: 2 })).toEqual({ bills: [], short: 0 });
    expect(scheduledCoverage({ items: [], available: -20, decimals: 2 })).toEqual({ bills: [], short: 0 });
  });

  it('ignores inflows, so expected money covers nothing', () => {
    const items = [
      bill({ id: 'salary', date: '2026-09-01', amount: 500 }),
      bill({ id: 'rent', date: '2026-09-02', amount: -100 }),
    ];
    const result = scheduledCoverage({ items, available: 60, decimals: 2 });
    expect(result.bills.map(({ item }) => item.id)).toEqual(['rent']);
    expect(result.short).toBe(40);
  });

  it('keeps the input order for bills on the same date', () => {
    const items = [
      bill({ id: 'first', date: '2026-09-10', amount: -50 }),
      bill({ id: 'second', date: '2026-09-10', amount: -50 }),
      bill({ id: 'earlier', date: '2026-09-01', amount: -10 }),
    ];
    const result = scheduledCoverage({ items, available: 60, decimals: 2 });
    expect(result.bills.map(({ item, short }) => ({ id: item.id, short }))).toEqual([
      { id: 'earlier', short: 0 },
      { id: 'first', short: 0 },
      { id: 'second', short: 50 },
    ]);
  });
});

describe('safeToSpend', () => {
  const item = ({ amount, lineId = 'home' }: { amount: number; lineId?: string | null }) => ({ amount, lineId });

  it('takes the scheduled outflows off available, whatever inflows are expected', () => {
    const items = [item({ amount: -500 }), item({ amount: -200, lineId: 'fun' }), item({ amount: 300 })];
    expect(safeToSpend({ items, available: 1000, decimals: 2 })).toEqual({ upcoming: 700, amount: 300 });
  });

  it('goes below zero when available is short or already negative', () => {
    const items = [item({ amount: -500 })];
    expect(safeToSpend({ items, available: 400, decimals: 2 })).toEqual({ upcoming: 500, amount: -100 });
    expect(safeToSpend({ items, available: -20, decimals: 2 })).toEqual({ upcoming: 500, amount: -520 });
  });

  it('leaves out bills outside every line', () => {
    const items = [item({ amount: -500, lineId: null }), item({ amount: -40 })];
    expect(safeToSpend({ items, available: 100, decimals: 2 })).toEqual({ upcoming: 40, amount: 60 });
    expect(safeToSpend({ items: items.slice(0, 1), available: 100, decimals: 2 })).toBeNull();
  });

  it('is null with nothing to take off', () => {
    expect(safeToSpend({ items: [], available: 100, decimals: 2 })).toBeNull();
    expect(safeToSpend({ items: [item({ amount: 300 })], available: 100, decimals: 2 })).toBeNull();
  });

  it('drops float noise at the currency decimals', () => {
    const items = [item({ amount: -0.1 }), item({ amount: -0.2 })];
    expect(safeToSpend({ items, available: 0.3, decimals: 2 })).toEqual({ upcoming: 0.3, amount: 0 });
    expect(safeToSpend({ items: [item({ amount: -0.1 })], available: 0.3, decimals: 2 })).toEqual({
      upcoming: 0.1,
      amount: 0.2,
    });
    expect(safeToSpend({ items: [item({ amount: -0.00000001 })], available: 1, decimals: 8 })).toEqual({
      upcoming: 0.00000001,
      amount: 0.99999999,
    });
  });
});

describe('availableAfterAssign', () => {
  const period = { startDate: '2026-09-01' };
  const now = new Date(2026, 8, 15);
  const covered = { assigned: 300, autoAssigned: 200, available: 0 };
  const after = (input: { assigned: number; autoCover: boolean; now?: Date }) =>
    availableAfterAssign({ line: covered, period, decimals: 2, now, ...input });

  it('shrinks the cover before it raises available', () => {
    expect(after({ assigned: 400, autoCover: true })).toBe(0);
    expect(after({ assigned: 550, autoCover: true })).toBe(50);
  });

  it('shows the overspend again once auto-cover is switched off', () => {
    expect(after({ assigned: 300, autoCover: false })).toBe(-200);
  });

  it('covers nothing in a period that has not started', () => {
    const line = { assigned: 100, autoAssigned: 0, available: -80 };
    const input = { line, assigned: 100, autoCover: true, period, decimals: 2 };

    expect(availableAfterAssign({ ...input, now: new Date(2026, 7, 31) })).toBe(-80);
    expect(availableAfterAssign({ ...input, now: new Date(2026, 8, 1) })).toBe(0);
  });
});

describe('isPastPeriod', () => {
  const period = { endDate: '2026-10-01' };

  it('counts a period as past from its exclusive end date', () => {
    expect(isPastPeriod({ period, now: new Date(2026, 8, 30, 23) })).toBe(false);
    expect(isPastPeriod({ period, now: new Date(2026, 9, 1) })).toBe(true);
  });
});

describe('scheduledForLines', () => {
  const item = ({ id, date, amount, lineId }: Pick<BudgetPlanScheduledItem, 'id' | 'date' | 'amount' | 'lineId'>) =>
    ({
      id,
      date,
      amount,
      lineId,
      source: 'planned',
      name: id,
      currencyCode: 'USD',
      nativeAmount: amount,
      categoryId: null,
      accountId: null,
    }) satisfies BudgetPlanScheduledItem;

  const scheduled: BudgetPlanScheduled = {
    items: [
      item({ id: 'rent', date: '2026-09-24', amount: -1000, lineId: 'home' }),
      item({ id: 'gym', date: '2026-09-25', amount: -40, lineId: 'fun' }),
      item({ id: 'refund', date: '2026-09-27', amount: 15, lineId: 'fun' }),
      item({ id: 'bill', date: '2026-09-28', amount: -60, lineId: 'fun' }),
    ],
    outflows: { total: -1100, count: 3 },
    inflows: { total: 15, count: 1 },
    nextDate: '2026-09-24',
  };

  it('returns the whole period untouched without a line', () => {
    expect(scheduledForLines({ scheduled, lineIds: [] })).toBe(scheduled);
  });

  it('keeps only the line items and re-sums them', () => {
    expect(scheduledForLines({ scheduled, lineIds: ['fun'] })).toEqual({
      items: scheduled.items.slice(1),
      outflows: { total: -100, count: 2 },
      inflows: { total: 15, count: 1 },
      nextDate: '2026-09-25',
    });
  });

  it('returns the empty shape when the line has nothing scheduled', () => {
    expect(scheduledForLines({ scheduled, lineIds: ['car'] })).toEqual({
      items: [],
      outflows: { total: 0, count: 0 },
      inflows: { total: 0, count: 0 },
      nextDate: null,
    });
  });

  it('unions the items of several lines', () => {
    expect(scheduledForLines({ scheduled, lineIds: ['home', 'car'] })).toEqual({
      items: scheduled.items.slice(0, 1),
      outflows: { total: -1000, count: 1 },
      inflows: { total: 0, count: 0 },
      nextDate: '2026-09-24',
    });
  });
});

describe('trendPaddingStarts', () => {
  it('extrapolates earlier monthly periods so there are 6 slots', () => {
    expect(
      trendPaddingStarts({
        oldest: { startDate: '2026-08-01', endDate: '2026-09-01' },
        cadence: 'months',
        periodCount: 2,
      }),
    ).toEqual(['2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01']);
  });

  it('steps back by the period length for day cadences', () => {
    expect(
      trendPaddingStarts({
        oldest: { startDate: '2026-09-15', endDate: '2026-09-29' },
        cadence: 'days',
        periodCount: 4,
      }),
    ).toEqual(['2026-08-18', '2026-09-01']);
  });

  it('leaves semi-monthly padding unlabelled', () => {
    expect(
      trendPaddingStarts({
        oldest: { startDate: '2026-09-01', endDate: '2026-09-16' },
        cadence: 'semi_monthly',
        periodCount: 5,
      }),
    ).toEqual([null]);
  });

  it('adds no padding when every slot has a period', () => {
    expect(
      trendPaddingStarts({
        oldest: { startDate: '2026-04-01', endDate: '2026-05-01' },
        cadence: 'months',
        periodCount: 6,
      }),
    ).toEqual([]);
  });
});

describe('goalStatusDisplay', () => {
  const goal = { frequency: 'every_period' as const, status: 'funded' as const, progress: 50, target: 100 };

  it('tints an underfunded goal purple and fills the bar to progress over target', () => {
    expect(goalStatusDisplay({ goal: { ...goal, status: 'underfunded' } })).toEqual({
      kind: 'underfunded',
      percent: 50,
      textClass: 'text-primary-text',
      barClass: 'bg-primary',
    });
  });

  it('tints a funded goal green', () => {
    expect(goalStatusDisplay({ goal: { ...goal, progress: 100 } })).toMatchObject({
      kind: 'funded',
      percent: 100,
      textClass: 'text-success-text',
    });
  });

  it('shows an open-ended goal as progress in the accent colour', () => {
    const display = goalStatusDisplay({ goal: { ...goal, frequency: 'open_ended', progress: 87.6 } });
    expect(display).toMatchObject({ kind: 'progress', percent: 87, textClass: 'text-primary-text' });
  });

  it('keeps a dated goal as funded', () => {
    expect(goalStatusDisplay({ goal: { ...goal, frequency: 'by_date' } }).kind).toBe('funded');
  });

  it('fills an achieved goal and mutes a snoozed one', () => {
    expect(goalStatusDisplay({ goal: { ...goal, status: 'achieved', progress: 10 } }).percent).toBe(100);
    expect(goalStatusDisplay({ goal: { ...goal, status: 'snoozed' } })).toMatchObject({
      kind: 'snoozed',
      textClass: 'text-muted-foreground',
    });
  });

  it('clamps the bar between 0 and 100', () => {
    expect(goalStatusDisplay({ goal: { ...goal, progress: -20 } }).percent).toBe(0);
    expect(goalStatusDisplay({ goal: { ...goal, progress: 250 } }).percent).toBe(100);
    expect(goalStatusDisplay({ goal: { ...goal, target: 0 } }).percent).toBe(0);
  });
});

describe('goalPeriodUnit', () => {
  it('says month only for a one-month plan', () => {
    expect(goalPeriodUnit({ cadence: 'months', intervalN: 1 })).toBe('month');
    expect(goalPeriodUnit({ cadence: 'months', intervalN: 2 })).toBe('period');
    expect(goalPeriodUnit({ cadence: 'semi_monthly', intervalN: 1 })).toBe('period');
    expect(goalPeriodUnit({ cadence: 'days', intervalN: 7 })).toBe('period');
  });
});

describe('goalTitle / goalSubtitle', () => {
  const goal = { frequency: 'every_period' as const, weekday: null, anchorDate: null, dueDate: null };

  it('titles the goal by behaviour', () => {
    expect(goalTitle({ goal: { behavior: 'reach_balance', amount: 6500 } })).toEqual({
      key: 'budgetPlans.goals.title.reach_balance',
      params: { amount: { money: 6500 } },
    });
  });

  it('names the rhythm, using the plan unit for every period', () => {
    expect(goalSubtitle({ goal, unit: 'month' }).key).toBe('budgetPlans.goals.unit.month.frequency');
    expect(goalSubtitle({ goal, unit: 'period' }).key).toBe('budgetPlans.goals.unit.period.frequency');
    expect(goalSubtitle({ goal: { ...goal, frequency: 'weekly', weekday: 1 }, unit: 'month' })).toEqual({
      key: 'budgetPlans.goals.subtitle.weeklyOn',
      params: { weekday: { weekday: 1 } },
    });
    expect(goalSubtitle({ goal: { ...goal, frequency: 'biweekly' }, unit: 'month' }).key).toBe(
      'budgetPlans.goals.subtitle.biweekly',
    );
    expect(goalSubtitle({ goal: { ...goal, frequency: 'open_ended' }, unit: 'month' }).key).toBe(
      'budgetPlans.goals.subtitle.noDeadline',
    );
  });

  it('dates a dated goal by the active cycle, falling back to the anchor', () => {
    const byDate = { ...goal, frequency: 'by_date' as const, anchorDate: '2027-03-28' };
    expect(goalSubtitle({ goal: byDate, unit: 'month' })).toEqual({
      key: 'budgetPlans.goals.dueBy',
      params: { date: { date: '2027-03-28', pattern: 'PP' } },
    });
    const yearly = { ...goal, frequency: 'yearly' as const, anchorDate: '2026-03-28', dueDate: '2027-03-28' };
    expect(goalSubtitle({ goal: yearly, unit: 'month' }).params?.date).toEqual({
      date: '2027-03-28',
      pattern: 'd MMM',
    });
  });
});

describe('goalCaption', () => {
  const goal = {
    frequency: 'every_period' as const,
    status: 'underfunded' as const,
    ask: 71.43,
    progress: 0,
    target: 100,
    fundedThrough: null,
    nextNeededDate: null,
  };

  it('asks for the amount this period', () => {
    expect(goalCaption({ goal, unit: 'month' })).toEqual({
      part: { key: 'budgetPlans.goals.unit.month.need', params: { amount: { money: 71.43 } } },
      icon: null,
    });
  });

  it('asks by the next needed date for weekly goals', () => {
    const weekly = { ...goal, frequency: 'weekly' as const, nextNeededDate: '2026-09-19' };
    expect(goalCaption({ goal: weekly, unit: 'month' }).part).toEqual({
      key: 'budgetPlans.goals.needBy',
      params: { amount: { money: 71.43 }, date: { date: '2026-09-19', pattern: 'do' } },
    });
  });

  it('says how far a partly funded biweekly goal reaches', () => {
    const biweekly = { ...goal, frequency: 'biweekly' as const, fundedThrough: '2026-09-12' };
    expect(goalCaption({ goal: biweekly, unit: 'month' }).part.key).toBe('budgetPlans.goals.fundedThrough');
  });

  it('falls back to the generic ask for a weekly goal with no funded-through or next needed date', () => {
    const weekly = { ...goal, frequency: 'weekly' as const };
    expect(goalCaption({ goal: weekly, unit: 'period' })).toEqual({
      part: { key: 'budgetPlans.goals.unit.period.need', params: { amount: { money: 71.43 } } },
      icon: null,
    });
  });

  it('marks funded, achieved and snoozed goals', () => {
    expect(goalCaption({ goal: { ...goal, status: 'funded' }, unit: 'month' })).toEqual({
      part: { key: 'budgetPlans.goals.status.funded' },
      icon: 'check',
    });
    expect(goalCaption({ goal: { ...goal, status: 'achieved' }, unit: 'month' }).part.key).toBe(
      'budgetPlans.goals.status.achieved',
    );
    expect(goalCaption({ goal: { ...goal, status: 'snoozed' }, unit: 'month' })).toEqual({
      part: { key: 'budgetPlans.goals.status.snoozed' },
      icon: 'moon',
    });
  });

  it('shows an open-ended goal as a fraction', () => {
    const openEnded = { ...goal, frequency: 'open_ended' as const, status: 'funded' as const, progress: 13073.5 };
    expect(goalCaption({ goal: { ...openEnded, target: 15000 }, unit: 'month' }).part).toEqual({
      key: 'budgetPlans.goals.progressFraction',
      params: { progress: { money: 13073.5 }, target: { money: 15000 }, percent: { value: 87 } },
    });
  });
});

describe('goalPeekStats', () => {
  const goal = { progress: 40, target: 100, periodTarget: 100, ask: 60 };
  const line = { assigned: 40, autoAssigned: 0 };
  const labels = (stats: { labelKey: string }[]) => stats.map((stat) => stat.labelKey.split('.').pop());

  it('shows saved, target, left to save and need for a balance goal', () => {
    const stats = goalPeekStats({ goal: { ...goal, behavior: 'reach_balance' }, line, unit: 'month' });
    expect(labels(stats)).toEqual(['saved', 'target', 'leftToSave', 'needLabel']);
    expect(stats.map((stat) => stat.amount)).toEqual([40, 100, 60, 60]);
  });

  it('shows balance and refill target for refill up to', () => {
    const stats = goalPeekStats({ goal: { ...goal, behavior: 'refill_up_to' }, line, unit: 'month' });
    expect(labels(stats)).toEqual(['balance', 'refillTo', 'needLabel']);
  });

  it('counts an auto-cover amount as budgeted', () => {
    const covered = { assigned: 40, autoAssigned: 25 };
    const stats = goalPeekStats({ goal: { ...goal, behavior: 'budget_another' }, line: covered, unit: 'period' });

    expect(stats[0]).toEqual({ labelKey: 'budgetPlans.goals.unit.period.budgeted', amount: 65 });
  });

  it('shows budgeted and this period target for budget another', () => {
    const stats = goalPeekStats({ goal: { ...goal, behavior: 'budget_another' }, line, unit: 'period' });
    expect(stats).toEqual([
      { labelKey: 'budgetPlans.goals.unit.period.budgeted', amount: 40 },
      { labelKey: 'budgetPlans.goals.unit.period.target', amount: 100 },
      { labelKey: 'budgetPlans.goals.unit.period.needLabel', amount: 60 },
    ]);
  });

  it('uses the period target, not the cycle total, for a dated budget another', () => {
    const dated = { ...goal, behavior: 'budget_another' as const, target: 6500, periodTarget: 571.43 };
    expect(goalPeekStats({ goal: dated, line, unit: 'month' })[1]!.amount).toBe(571.43);
  });
});

const editorState = (overrides: Partial<GoalEditorState> = {}): GoalEditorState => ({
  ...goalEditorStateFrom({ goal: null }),
  amount: 100,
  ...overrides,
});

describe('goalEditorStateFrom', () => {
  it('starts a new goal as an every-period budget on Mondays', () => {
    expect(goalEditorStateFrom({ goal: null })).toEqual({
      frequency: 'every_period',
      behavior: 'budget_another',
      amount: null,
      weekday: 1,
      anchorDate: null,
      repeats: false,
      repeatEvery: 1,
      repeatUnit: 'months',
      hasStopAtBalance: false,
      stopAtBalance: null,
      hasFundingCap: false,
      fundingCap: null,
    });
  });

  it('reads an existing goal back', () => {
    const state = goalEditorStateFrom({
      goal: {
        frequency: 'by_date',
        behavior: 'refill_up_to',
        amount: 500,
        weekday: null,
        anchorDate: '2027-03-28',
        repeatEvery: 3,
        repeatUnit: 'months',
        stopAtBalance: null,
        fundingCap: 80,
      },
    });
    expect(state).toMatchObject({ frequency: 'by_date', repeats: true, repeatEvery: 3, hasFundingCap: true });
    expect(state.anchorDate?.getDate()).toBe(28);
  });
});

describe('setGoalFrequency', () => {
  it('resets the behaviour to the default and keeps the amount', () => {
    const state = editorState({ behavior: 'refill_up_to', amount: 250 });
    expect(setGoalFrequency({ state, frequency: 'by_date' })).toMatchObject({
      behavior: 'reach_balance',
      amount: 250,
    });
    expect(setGoalFrequency({ state, frequency: 'open_ended' }).behavior).toBe('reach_balance');
    expect(setGoalFrequency({ state, frequency: 'weekly' }).behavior).toBe('budget_another');
  });
});

describe('goalEditorFields', () => {
  const fields = ({ frequency, behavior }: Pick<GoalEditorState, 'frequency' | 'behavior'>) =>
    goalEditorFields({ state: { frequency, behavior } });

  it('asks for a weekday only on a weekly goal', () => {
    expect(fields({ frequency: 'weekly', behavior: 'budget_another' }).weekday).toBe(true);
    for (const frequency of ['biweekly', 'every_period', 'yearly', 'by_date', 'open_ended'] as const) {
      expect(fields({ frequency, behavior: 'budget_another' }).weekday).toBe(false);
    }
  });

  it('asks for an anchor date on biweekly, yearly and by-date goals', () => {
    for (const frequency of ['biweekly', 'yearly', 'by_date'] as const) {
      expect(fields({ frequency, behavior: 'budget_another' }).anchorDate).toBe(true);
    }
    for (const frequency of ['weekly', 'every_period', 'open_ended'] as const) {
      expect(fields({ frequency, behavior: 'budget_another' }).anchorDate).toBe(false);
    }
  });

  it('offers repeat on a by-date goal unless it saves up to a balance', () => {
    expect(fields({ frequency: 'by_date', behavior: 'budget_another' }).repeat).toBe(true);
    expect(fields({ frequency: 'by_date', behavior: 'refill_up_to' }).repeat).toBe(true);
    expect(fields({ frequency: 'by_date', behavior: 'reach_balance' }).repeat).toBe(false);
    expect(fields({ frequency: 'yearly', behavior: 'budget_another' }).repeat).toBe(false);
  });

  it('ties the stop-at balance to budget_another and the funding cap to refill_up_to', () => {
    expect(fields({ frequency: 'every_period', behavior: 'budget_another' })).toMatchObject({
      stopAtBalance: true,
      fundingCap: false,
    });
    expect(fields({ frequency: 'every_period', behavior: 'refill_up_to' })).toMatchObject({
      stopAtBalance: false,
      fundingCap: true,
    });
    expect(fields({ frequency: 'open_ended', behavior: 'reach_balance' })).toMatchObject({
      stopAtBalance: false,
      fundingCap: false,
    });
  });
});

describe('validateGoalEditor', () => {
  const now = new Date(2026, 8, 23, 12);
  const valid = { amount: null, anchorDate: null, repeatEvery: null, stopAtBalance: null, fundingCap: null };

  it('passes a positive amount', () => {
    expect(validateGoalEditor({ state: editorState(), now })).toEqual(valid);
  });

  it('rejects a missing, zero or negative amount', () => {
    for (const amount of [null, 0, -5]) {
      expect(validateGoalEditor({ state: editorState({ amount }), now }).amount).toBe(
        'budgetPlans.goals.errors.amount',
      );
    }
  });

  it('requires a date for biweekly, yearly and by date', () => {
    for (const frequency of ['biweekly', 'yearly', 'by_date'] as const) {
      expect(validateGoalEditor({ state: editorState({ frequency }), now }).anchorDate).toBe(
        'budgetPlans.goals.errors.dateRequired',
      );
    }
    expect(validateGoalEditor({ state: editorState({ anchorDate: new Date('nope') }), now }).anchorDate).toBeNull();
  });

  it('requires a future due date only for a non-repeating by-date goal', () => {
    const past = new Date(2026, 0, 1);
    const byDate = editorState({ frequency: 'by_date', behavior: 'reach_balance', anchorDate: past });
    expect(validateGoalEditor({ state: byDate, now }).anchorDate).toBe('budgetPlans.goals.errors.dueDateFuture');
    expect(validateGoalEditor({ state: { ...byDate, anchorDate: new Date(2026, 8, 24) }, now }).anchorDate).toBeNull();
    expect(
      validateGoalEditor({ state: { ...byDate, behavior: 'budget_another', repeats: true }, now }).anchorDate,
    ).toBeNull();
    expect(validateGoalEditor({ state: { ...byDate, frequency: 'yearly' }, now }).anchorDate).toBeNull();
  });

  it('bounds the repeat by its unit', () => {
    const repeating = editorState({
      frequency: 'by_date',
      behavior: 'budget_another',
      anchorDate: new Date(2027, 0, 1),
      repeats: true,
    });
    expect(validateGoalEditor({ state: { ...repeating, repeatEvery: 11 }, now }).repeatEvery).toBeNull();
    expect(validateGoalEditor({ state: { ...repeating, repeatEvery: 12 }, now }).repeatEvery).toBe(
      'budgetPlans.goals.errors.repeatEvery',
    );
    expect(validateGoalEditor({ state: { ...repeating, repeatEvery: 6, repeatUnit: 'years' }, now }).repeatEvery).toBe(
      'budgetPlans.goals.errors.repeatEvery',
    );
    expect(validateGoalEditor({ state: { ...repeating, repeatEvery: 1.5 }, now }).repeatEvery).not.toBeNull();
    expect(
      validateGoalEditor({ state: { ...repeating, behavior: 'reach_balance', repeatEvery: 99 }, now }).repeatEvery,
    ).toBeNull();
  });

  it('checks a switched-on cap only for its behaviour', () => {
    const stop = editorState({ hasStopAtBalance: true, stopAtBalance: null });
    expect(validateGoalEditor({ state: stop, now }).stopAtBalance).toBe('budgetPlans.goals.errors.amount');
    expect(validateGoalEditor({ state: { ...stop, behavior: 'refill_up_to' }, now }).stopAtBalance).toBeNull();
    const cap = editorState({ behavior: 'refill_up_to', hasFundingCap: true, fundingCap: 0 });
    expect(validateGoalEditor({ state: cap, now }).fundingCap).toBe('budgetPlans.goals.errors.amount');
  });
});

describe('buildGoalPayload', () => {
  const anchorDate = new Date(2027, 2, 28);

  it('sends an every-period goal with every optional field cleared', () => {
    expect(buildGoalPayload({ state: editorState({ anchorDate, weekday: 3 }) })).toEqual({
      frequency: 'every_period',
      behavior: 'budget_another',
      amount: 100,
      weekday: null,
      anchorDate: null,
      repeatEvery: null,
      repeatUnit: null,
      stopAtBalance: null,
      fundingCap: null,
    });
  });

  it('sends the weekday only for weekly and the date for anchored frequencies', () => {
    expect(buildGoalPayload({ state: editorState({ frequency: 'weekly', weekday: 0 }) }).weekday).toBe(0);
    expect(buildGoalPayload({ state: editorState({ frequency: 'biweekly', anchorDate }) })).toMatchObject({
      weekday: null,
      anchorDate: '2027-03-28',
    });
  });

  it('sends the repeat only for a repeating by-date budget another or refill', () => {
    const state = editorState({
      frequency: 'by_date',
      behavior: 'budget_another',
      anchorDate,
      repeats: true,
      repeatEvery: 2,
      repeatUnit: 'years',
    });
    expect(buildGoalPayload({ state })).toMatchObject({ repeatEvery: 2, repeatUnit: 'years' });
    expect(buildGoalPayload({ state: { ...state, behavior: 'reach_balance' } })).toMatchObject({
      repeatEvery: null,
      repeatUnit: null,
    });
    expect(buildGoalPayload({ state: { ...state, repeats: false } }).repeatEvery).toBeNull();
  });

  it('sends a switched-on cap only for its behaviour', () => {
    const state = editorState({ hasStopAtBalance: true, stopAtBalance: 500, hasFundingCap: true, fundingCap: 50 });
    expect(buildGoalPayload({ state })).toMatchObject({ stopAtBalance: 500, fundingCap: null });
    expect(buildGoalPayload({ state: { ...state, behavior: 'refill_up_to' } })).toMatchObject({
      stopAtBalance: null,
      fundingCap: 50,
    });
    expect(buildGoalPayload({ state: { ...state, hasStopAtBalance: false } }).stopAtBalance).toBeNull();
  });

  it('adds the period only when given', () => {
    expect(buildGoalPayload({ state: editorState(), periodId: '42' }).periodId).toBe('42');
    expect(buildGoalPayload({ state: editorState() })).not.toHaveProperty('periodId');
  });
});

describe('goalSummary', () => {
  const anchorDate = new Date(2027, 2, 28);

  it('describes an every-period goal in the plan unit', () => {
    expect(goalSummary({ state: editorState(), unit: 'month' })).toEqual({
      key: 'budgetPlans.goals.summary.budget_another',
      params: { amount: { money: 100 }, when: { part: { key: 'budgetPlans.goals.unit.month.each' } } },
    });
    expect(goalSummary({ state: editorState({ behavior: 'refill_up_to' }), unit: 'period' })).toEqual({
      key: 'budgetPlans.goals.summary.refill_up_to',
      params: { amount: { money: 100 }, when: { part: { key: 'budgetPlans.goals.unit.period.each' } } },
    });
  });

  it('names the weekday of a weekly goal', () => {
    expect(
      goalSummary({ state: editorState({ frequency: 'weekly', weekday: 1 }), unit: 'month' })?.params?.when,
    ).toEqual({ part: { key: 'budgetPlans.goals.when.eachWeekOn', params: { weekday: { weekday: 1 } } } });
  });

  it('describes balance goals with and without a deadline', () => {
    expect(
      goalSummary({
        state: editorState({ frequency: 'by_date', behavior: 'reach_balance', anchorDate }),
        unit: 'month',
      }),
    ).toEqual({
      key: 'budgetPlans.goals.summary.by_date',
      params: { amount: { money: 100 }, date: { date: '2027-03-28', pattern: 'PP' } },
    });
    expect(
      goalSummary({ state: editorState({ frequency: 'open_ended', behavior: 'reach_balance' }), unit: 'month' }),
    ).toEqual({ key: 'budgetPlans.goals.summary.open_ended', params: { amount: { money: 100 } } });
  });

  it('adds the repeat interval to a repeating by-date goal', () => {
    const state = editorState({ frequency: 'by_date', anchorDate, repeats: true, repeatEvery: 1, repeatUnit: 'years' });
    expect(goalSummary({ state, unit: 'month' })?.params?.when).toEqual({
      part: {
        key: 'budgetPlans.goals.when.byDateRepeating.years',
        params: { date: { date: '2027-03-28', pattern: 'PP' }, count: { value: 1 } },
      },
    });
    expect(goalSummary({ state: { ...state, repeats: false }, unit: 'month' })?.params?.when).toEqual({
      part: { key: 'budgetPlans.goals.when.byDate', params: { date: { date: '2027-03-28', pattern: 'PP' } } },
    });
  });

  it('stays empty without an amount or, for by date, a due date', () => {
    expect(goalSummary({ state: editorState({ amount: null }), unit: 'month' })).toBeNull();
    expect(goalSummary({ state: editorState({ frequency: 'by_date' }), unit: 'month' })).toBeNull();
  });
});

describe('groupLines', () => {
  const groups = [
    { id: 'bills', name: 'Bills' },
    { id: 'fun', name: 'Fun' },
  ];

  it('splits lines into ungrouped and per-group sections in group order, keeping line order', () => {
    const lines = [
      { id: 'a', groupId: 'fun' },
      { id: 'b', groupId: null },
      { id: 'c', groupId: 'bills' },
      { id: 'd', groupId: 'fun' },
    ];
    const result = groupLines({ lines, groups });
    expect(result.ungrouped.map((line) => line.id)).toEqual(['b']);
    expect(
      result.groups.map(({ group, lines: sectionLines }) => [group.id, sectionLines.map((line) => line.id)]),
    ).toEqual([
      ['bills', ['c']],
      ['fun', ['a', 'd']],
    ]);
  });

  it('keeps empty groups and treats a line with an unknown group as ungrouped', () => {
    const result = groupLines({ lines: [{ id: 'a', groupId: 'gone' }], groups });
    expect(result.ungrouped.map((line) => line.id)).toEqual(['a']);
    expect(result.groups.map(({ lines: sectionLines }) => sectionLines.length)).toEqual([0, 0]);
  });
});

describe('headerStats', () => {
  it('lists assigned, spent, available and overspent with the overspent line count', () => {
    const result = headerStats({
      view: {
        header: { totalAssigned: 500, totalActivity: -320, totalAvailable: 180 },
        lines: [{ available: -20 }, { available: 250 }, { available: -50 }],
      } as Parameters<typeof headerStats>[0]['view'],
    });
    expect(result.overspentLineCount).toBe(2);
    expect(result.stats.map(({ key, amount, toned }) => ({ key, amount, toned }))).toEqual([
      { key: 'assigned', amount: 500, toned: false },
      { key: 'spent', amount: 320, toned: false },
      { key: 'available', amount: 180, toned: true },
      { key: 'overspent', amount: -70, toned: true },
    ]);
  });
});

describe('sumLineTotals', () => {
  it('sums assigned, activity and available', () => {
    expect(
      sumLineTotals({
        lines: [
          { carriedIn: 10, assigned: 100, activity: -40, available: 60 },
          { carriedIn: 0, assigned: 50, activity: -80, available: -30 },
        ],
        decimals: 2,
      }),
    ).toEqual({ carriedIn: 10, assigned: 150, autoAssigned: 0, activity: -120, available: 30 });
  });

  it('sums the auto-cover amounts apart from the typed ones', () => {
    const totals = sumLineTotals({
      lines: [
        { carriedIn: 0, assigned: 100, autoAssigned: 30, activity: -130, available: 0 },
        { carriedIn: 0, assigned: 50, autoAssigned: 0, activity: -20, available: 30 },
      ],
      decimals: 2,
    });

    expect(totals).toMatchObject({ assigned: 150, autoAssigned: 30 });
  });

  it('returns zeros for no lines', () => {
    expect(sumLineTotals({ lines: [], decimals: 2 })).toEqual({
      carriedIn: 0,
      assigned: 0,
      autoAssigned: 0,
      activity: 0,
      available: 0,
    });
  });

  it('rounds float residue to a positive zero', () => {
    const line = { carriedIn: 0, assigned: 0, activity: 0 };
    const { available } = sumLineTotals({
      lines: [
        { ...line, available: 10.1 },
        { ...line, available: 20.2 },
        { ...line, available: -30.3 },
      ],
      decimals: 2,
    });
    expect(Object.is(available, 0)).toBe(true);
  });

  it.each<[number, 'available' | 'assigned', number, number, number]>([
    [3, 'available', 1.234, 2.345, 3.579],
    [0, 'assigned', 1500, 2501, 4001],
  ])('at %d base currency decimals sums %s: %d + %d = %d', (decimals, field, first, second, expected) => {
    const line = { carriedIn: 0, assigned: 0, activity: 0, available: 0 };
    const totals = sumLineTotals({
      lines: [
        { ...line, [field]: first },
        { ...line, [field]: second },
      ],
      decimals,
    });
    expect(totals[field]).toBe(expected);
  });
});

describe('layoutStateFrom / buildLayoutPayload', () => {
  const line = ({
    id,
    sortOrder,
    groupId = null,
    activeUntil = null,
  }: {
    id: string;
    sortOrder: number;
    groupId?: string | null;
    activeUntil?: string | null;
  }) => ({ id, name: id.toUpperCase(), sortOrder, groupId, activeUntil });

  const groups = [
    { id: 'bills', name: 'Bills' },
    { id: 'fun', name: 'Fun' },
  ];

  it('orders live lines by sortOrder inside each section and leaves archived lines out', () => {
    const state = layoutStateFrom({
      lines: [
        line({ id: 'rent', sortOrder: 1, groupId: 'bills' }),
        line({ id: 'power', sortOrder: 0, groupId: 'bills' }),
        line({ id: 'old', sortOrder: 2, groupId: 'bills', activeUntil: '2026-01-01' }),
        line({ id: 'misc', sortOrder: 0 }),
      ],
      groups,
    });
    expect(state).toEqual({
      ungrouped: [{ id: 'misc', name: 'MISC' }],
      groups: [
        {
          id: 'bills',
          name: 'Bills',
          lines: [
            { id: 'power', name: 'POWER' },
            { id: 'rent', name: 'RENT' },
          ],
        },
        { id: 'fun', name: 'Fun', lines: [] },
      ],
    });
  });

  it('builds the payload from the edited state, listing every group even when empty', () => {
    expect(
      buildLayoutPayload({
        state: {
          ungrouped: [{ id: 'rent', name: 'Rent' }],
          groups: [
            { id: 'fun', name: 'Fun', lines: [{ id: 'movies', name: 'Movies' }] },
            { id: 'bills', name: 'Bills', lines: [] },
          ],
        },
      }),
    ).toEqual({
      groups: [
        { id: 'fun', lineIds: ['movies'] },
        { id: 'bills', lineIds: [] },
      ],
      ungroupedLineIds: ['rent'],
    });
  });
});

describe('paceStateOf', () => {
  it('is over whenever the line is overspent, pace or not', () => {
    expect(paceStateOf({ spentPercent: 120, expectedPercent: 90, available: -1 })).toBe('over');
    expect(paceStateOf({ spentPercent: 120, expectedPercent: null, available: -1 })).toBe('over');
  });

  it('has no state without a pace', () => {
    expect(paceStateOf({ spentPercent: 90, expectedPercent: null, available: 0 })).toBeNull();
  });

  it('is ahead only past the tolerance', () => {
    expect(paceStateOf({ spentPercent: 40 + PACE_TOLERANCE, expectedPercent: 40, available: 0 })).toBe('ok');
    expect(paceStateOf({ spentPercent: 40 + PACE_TOLERANCE + 0.1, expectedPercent: 40, available: 0 })).toBe('ahead');
    expect(paceStateOf({ spentPercent: 10, expectedPercent: 40, available: 0 })).toBe('ok');
  });
});

describe('aggregatePace', () => {
  it('weights each expected share by the line funding and skips lines without pace', () => {
    const result = aggregatePace({
      lines: [
        { carriedIn: 0, assigned: 100, pace: { basis: 'even', expectedPercent: 50 } },
        { carriedIn: 100, assigned: 200, pace: { basis: 'even', expectedPercent: 10 } },
        { carriedIn: 0, assigned: 0, pace: null },
        { carriedIn: 0, assigned: 500 },
      ],
    });
    expect(result?.expectedPercent).toBeCloseTo(((50 + 30) / 400) * 100);
    expect(result?.basisLabel).toBe('elapsed');
  });

  it('labels the basis as usual when any line uses history or schedule', () => {
    expect(
      aggregatePace({
        lines: [
          { carriedIn: 0, assigned: 100, pace: { basis: 'even', expectedPercent: 50 } },
          { carriedIn: 0, assigned: 100, pace: { basis: 'schedule', expectedPercent: 70 } },
        ],
      }),
    ).toEqual({ expectedPercent: 60, basisLabel: 'usual' });
  });

  it('counts a negative carry-in as no funding', () => {
    expect(
      aggregatePace({ lines: [{ carriedIn: -50, assigned: 100, pace: { basis: 'history', expectedPercent: 30 } }] }),
    ).toEqual({ expectedPercent: 30, basisLabel: 'usual' });
  });

  it('is null when no line has a pace', () => {
    expect(aggregatePace({ lines: [{ carriedIn: 0, assigned: 100, pace: null }] })).toBeNull();
    expect(aggregatePace({ lines: [] })).toBeNull();
  });
});

describe('linePaceOf', () => {
  const line = ({
    activity,
    pace,
  }: {
    activity: number;
    pace: { basis: 'history'; expectedPercent: number } | null;
  }) => ({
    carriedIn: 0,
    assigned: 200,
    activity,
    available: 200 + activity,
    pace,
  });

  it('compares spent over funded with the expected share', () => {
    expect(linePaceOf({ line: line({ activity: -120, pace: { basis: 'history', expectedPercent: 40 } }) }).state).toBe(
      'ahead',
    );
    expect(linePaceOf({ line: line({ activity: -100, pace: { basis: 'history', expectedPercent: 40 } }) }).state).toBe(
      'ok',
    );
  });

  it('keeps the overspent state without a pace', () => {
    expect(linePaceOf({ line: line({ activity: -250, pace: null }) }).state).toBe('over');
    expect(linePaceOf({ line: line({ activity: -150, pace: null }) }).state).toBeNull();
  });

  it('reports over instead of ahead when an overspent line has a pace', () => {
    expect(linePaceOf({ line: line({ activity: -250, pace: { basis: 'history', expectedPercent: 40 } }) }).state).toBe(
      'over',
    );
  });
});

describe('panelPaceOf', () => {
  const period = { startDate: '2026-09-01', endDate: '2026-10-01' };
  const now = new Date(2026, 8, 15);

  it('is over when something was spent with nothing funded', () => {
    const figures = { carriedIn: 0, assigned: 0, activity: -20, available: -20 };
    expect(panelPaceOf({ figures, period, pace: null, now }).state).toBe('over');
  });

  it('is over when a carried-in deficit leaves the line overspent', () => {
    const figures = { carriedIn: -50, assigned: 100, activity: -80, available: -30 };
    const pace = { expectedPercent: 70, basisLabel: 'usual' as const };
    expect(panelPaceOf({ figures, period, pace, now }).state).toBe('over');
  });

  it('is ahead when a funded line spends past the expected share', () => {
    const figures = { carriedIn: 0, assigned: 200, activity: -120, available: 80 };
    const pace = { expectedPercent: 40, basisLabel: 'usual' as const };
    expect(panelPaceOf({ figures, period, pace, now })).toMatchObject({ spent: 120, total: 200, state: 'ahead' });
  });
});

describe('paceCaptionNumbers', () => {
  it('measures how far spent runs past the expected amount and spreads what is left over the days left', () => {
    expect(paceCaptionNumbers({ spent: 300, funded: 500, available: 200, expectedPercent: 40, daysLeft: 10 })).toEqual({
      aheadBy: 100,
      perDay: 20,
    });
  });

  it('gives a negative aheadBy when spent is below the expected amount', () => {
    expect(
      paceCaptionNumbers({ spent: 100, funded: 500, available: 400, expectedPercent: 40, daysLeft: 10 }).aheadBy,
    ).toBe(-100);
  });

  it('has no per-day figure on the last day or with nothing left', () => {
    expect(
      paceCaptionNumbers({ spent: 300, funded: 500, available: 200, expectedPercent: 40, daysLeft: 0 }).perDay,
    ).toBeNull();
    expect(
      paceCaptionNumbers({ spent: 500, funded: 500, available: 0, expectedPercent: 40, daysLeft: 5 }).perDay,
    ).toBeNull();
  });
});

describe('pool suggestions', () => {
  type GoalFields = { ask: number; status?: string; nextNeededDate?: string | null; dueDate?: string | null };
  const line = ({
    lineId,
    groupId = null,
    assigned = 0,
    poolAssigned = assigned,
    available = 0,
    assignedSource = 'baseline',
    goal = null,
  }: {
    lineId: string;
    groupId?: string | null;
    assigned?: number;
    poolAssigned?: number;
    available?: number;
    assignedSource?: 'override' | 'baseline' | 'none';
    goal?: GoalFields | null;
  }) =>
    ({
      lineId,
      name: lineId,
      groupId,
      assigned,
      autoAssigned: 0,
      poolAssigned,
      available,
      assignedSource,
      goal: goal && { status: 'underfunded', nextNeededDate: null, dueDate: null, ...goal },
    }) as unknown as BudgetPlanPeriodViewLine;
  const view = ({ lines, groups = [] }: { lines: BudgetPlanPeriodViewLine[]; groups?: string[] }) => ({
    lines,
    groups: groups.map((id) => ({ id }) as BudgetPlanLineGroup),
  });

  describe('goalFundingItems', () => {
    it('lists underfunded asks, soonest needed first, undated last, ties in grid order', () => {
      const lines = [
        line({ lineId: 'grouped-undated', groupId: 'g', goal: { ask: 5 } }),
        line({ lineId: 'late', goal: { ask: 10, dueDate: '2026-12-20' } }),
        line({ lineId: 'soon', goal: { ask: 20, nextNeededDate: '2026-11-25', dueDate: '2026-12-31' } }),
        line({ lineId: 'undated', goal: { ask: 30 } }),
        line({ lineId: 'tie', goal: { ask: 40, dueDate: '2026-12-20' } }),
      ];
      expect(goalFundingItems({ view: view({ lines, groups: ['g'] }) })).toEqual([
        { lineId: 'soon', amount: 20 },
        { lineId: 'late', amount: 10 },
        { lineId: 'tie', amount: 40 },
        { lineId: 'undated', amount: 30 },
        { lineId: 'grouped-undated', amount: 5 },
      ]);
    });

    it('skips funded, snoozed and zero-ask goals and lines without one', () => {
      const lines = [
        line({ lineId: 'funded', goal: { ask: 10, status: 'funded' } }),
        line({ lineId: 'snoozed', goal: { ask: 10, status: 'snoozed' } }),
        line({ lineId: 'zero', goal: { ask: 0 } }),
        line({ lineId: 'none' }),
      ];
      expect(goalFundingItems({ view: view({ lines }) })).toEqual([]);
    });
  });

  describe('fillInOrder', () => {
    const items = [
      { lineId: 'a', amount: 30.1 },
      { lineId: 'b', amount: 50.2 },
      { lineId: 'c', amount: 10 },
    ];

    it('fills in order, the last one partially, and drops the rest', () => {
      expect(fillInOrder({ items, available: 50.3, decimals: 2 })).toEqual([
        { lineId: 'a', amount: 30.1 },
        { lineId: 'b', amount: 20.2 },
      ]);
    });

    it('keeps every item when there is enough', () => {
      expect(fillInOrder({ items, available: 100, decimals: 2 })).toEqual(items);
    });

    it('stops exactly at the available amount without float residue', () => {
      expect(fillInOrder({ items, available: 80.3, decimals: 2 })).toEqual(items.slice(0, 2));
    });

    it('partially fills the first item when available is smaller than it', () => {
      expect(fillInOrder({ items, available: 12.5, decimals: 2 })).toEqual([{ lineId: 'a', amount: 12.5 }]);
    });

    it.each([0, -5])('returns nothing for available %d', (available) => {
      expect(fillInOrder({ items, available, decimals: 2 })).toEqual([]);
    });
  });

  describe('overspendingItems', () => {
    it('covers each overspent line back to zero', () => {
      const lines = [line({ lineId: 'ok', available: 5 }), line({ lineId: 'over', available: -33.9 })];
      expect(overspendingItems({ view: view({ lines }) })).toEqual([{ lineId: 'over', amount: 33.9 }]);
    });

    it('returns nothing when no line is overspent', () => {
      expect(overspendingItems({ view: view({ lines: [line({ lineId: 'zero' })] }) })).toEqual([]);
    });
  });

  describe('repeatLastMonthItems', () => {
    it('nets an auto-cover amount out, so the line ends at last period amount', () => {
      const covered = { ...line({ lineId: 'covered', assigned: 300 }), autoAssigned: 100 };
      const previous = [{ lineId: 'covered', assigned: 500 }];

      const items = repeatLastMonthItems({ view: view({ lines: [covered] }), previous, decimals: 2 });

      expect(items).toEqual([{ lineId: 'covered', amount: 100 }]);
      expect(
        toAssignmentsPayload({ view: view({ lines: [covered] }), items, direction: 'assign', decimals: 2 }),
      ).toEqual({ assignments: [{ lineId: 'covered', amount: 500 }] });
    });

    it('tops up lines that got more last period, skipping the rest', () => {
      const lines = [
        line({ lineId: 'less', assigned: 100.1 }),
        line({ lineId: 'same', assigned: 50 }),
        line({ lineId: 'more', assigned: 80 }),
        line({ lineId: 'new', assigned: 0 }),
      ];
      const previous = [
        { lineId: 'less', assigned: 100.3 },
        { lineId: 'same', assigned: 50 },
        { lineId: 'more', assigned: 60 },
        { lineId: 'archived', assigned: 999 },
      ];
      expect(repeatLastMonthItems({ view: view({ lines }), previous, decimals: 2 })).toEqual([
        { lineId: 'less', amount: 0.2 },
      ]);
    });

    it('returns nothing without a previous period', () => {
      expect(
        repeatLastMonthItems({ view: view({ lines: [line({ lineId: 'a' })] }), previous: [], decimals: 2 }),
      ).toEqual([]);
    });
  });

  describe('leftoverTakeBackItems', () => {
    const lines = [
      line({ lineId: 'small', assigned: 50, available: 20 }),
      line({ lineId: 'most', assigned: 100, available: 80.3 }),
      line({ lineId: 'carried', assigned: 30, available: 500 }),
      line({ lineId: 'overspent', assigned: 300, available: -40 }),
      line({ lineId: 'unpooled', assigned: 100, poolAssigned: 0, available: 100 }),
    ];

    it('takes from the most left first until the shortfall is covered', () => {
      expect(leftoverTakeBackItems({ view: view({ lines }), shortfall: 100.4, decimals: 2 })).toEqual([
        { lineId: 'most', amount: 80.3 },
        { lineId: 'carried', amount: 20.1 },
      ]);
    });

    it('takes what there is when the shortfall is bigger than every leftover', () => {
      expect(leftoverTakeBackItems({ view: view({ lines }), shortfall: 1000, decimals: 2 })).toEqual([
        { lineId: 'most', amount: 80.3 },
        { lineId: 'carried', amount: 30 },
        { lineId: 'small', amount: 20 },
      ]);
    });

    it('keeps the grid order on a tie', () => {
      const tied = [
        line({ lineId: 'first', assigned: 10, available: 10 }),
        line({ lineId: 'second', assigned: 10, available: 10 }),
      ];
      expect(leftoverTakeBackItems({ view: view({ lines: tied }), shortfall: 5, decimals: 2 })).toEqual([
        { lineId: 'first', amount: 5 },
      ]);
    });

    it('returns nothing without a shortfall or leftovers', () => {
      expect(leftoverTakeBackItems({ view: view({ lines }), shortfall: 0, decimals: 2 })).toEqual([]);
      expect(leftoverTakeBackItems({ view: view({ lines: [lines[3]!] }), shortfall: 10, decimals: 2 })).toEqual([]);
    });
  });

  describe('toAssignmentsPayload', () => {
    const lines = [line({ lineId: 'a', assigned: 100.1 }), line({ lineId: 'b', assigned: 0.3 })];

    it('takes over an auto-cover amount when assigning', () => {
      const covered = { ...line({ lineId: 'c', assigned: 100 }), autoAssigned: 50 };

      expect(
        toAssignmentsPayload({
          view: view({ lines: [covered] }),
          items: [{ lineId: 'c', amount: 20 }],
          direction: 'assign',
          decimals: 2,
        }),
      ).toEqual({ assignments: [{ lineId: 'c', amount: 170 }] });
    });

    it('turns assign deltas into absolute amounts', () => {
      expect(
        toAssignmentsPayload({
          view: view({ lines }),
          items: [
            { lineId: 'a', amount: 0.2 },
            { lineId: 'b', amount: 0 },
            { lineId: 'gone', amount: 5 },
          ],
          direction: 'assign',
          decimals: 2,
        }),
      ).toEqual({ assignments: [{ lineId: 'a', amount: 100.3 }] });
    });

    it('takes take-back deltas off', () => {
      expect(
        toAssignmentsPayload({
          view: view({ lines }),
          items: [
            { lineId: 'a', amount: 0.2 },
            { lineId: 'b', amount: 0.1 },
          ],
          direction: 'takeBack',
          decimals: 2,
        }),
      ).toEqual({
        assignments: [
          { lineId: 'a', amount: 99.9 },
          { lineId: 'b', amount: 0.2 },
        ],
      });
    });
  });

  describe('toAssignmentsPayload at other decimals', () => {
    it.each([
      { decimals: 0, assigned: 100, amount: 7, assign: 107, takeBack: 93 },
      { decimals: 3, assigned: 100.001, amount: 0.002, assign: 100.003, takeBack: 99.999 },
    ])('assigns and takes back at $decimals decimals', ({ decimals, assigned, amount, assign, takeBack }) => {
      const lines = [line({ lineId: 'a', assigned })];
      const items = [{ lineId: 'a', amount }];
      expect(toAssignmentsPayload({ view: view({ lines }), items, direction: 'assign', decimals })).toEqual({
        assignments: [{ lineId: 'a', amount: assign }],
      });
      expect(toAssignmentsPayload({ view: view({ lines }), items, direction: 'takeBack', decimals })).toEqual({
        assignments: [{ lineId: 'a', amount: takeBack }],
      });
    });
  });

  describe('poolCost', () => {
    it('adds the baseline Ready to Assign does not count yet', () => {
      const future = line({ lineId: 'a', assigned: 80, poolAssigned: 0 });
      expect(poolCost({ line: future, amount: 20.1, decimals: 2 })).toBe(100.1);
    });

    it('is the amount when the pool counts all of assigned', () => {
      expect(poolCost({ line: line({ lineId: 'a', assigned: 80 }), amount: 20.1, decimals: 2 })).toBe(20.1);
    });
  });

  describe('undoAssignmentsPayload', () => {
    it('restores an override of exactly 0 as 0, not null', () => {
      const lines = [line({ lineId: 'zero', assigned: 0, assignedSource: 'override' })];
      expect(undoAssignmentsPayload({ view: view({ lines }), lineIds: ['zero'] })).toEqual({
        assignments: [{ lineId: 'zero', amount: 0 }],
      });
    });

    it('restores overrides and clears the ones the save added', () => {
      const lines = [
        line({ lineId: 'override', assigned: 40, assignedSource: 'override' }),
        line({ lineId: 'baseline', assigned: 100 }),
        line({ lineId: 'none', assignedSource: 'none' }),
      ];
      expect(
        undoAssignmentsPayload({ view: view({ lines }), lineIds: ['override', 'baseline', 'none', 'gone'] }),
      ).toEqual({
        assignments: [
          { lineId: 'override', amount: 40 },
          { lineId: 'baseline', amount: null },
          { lineId: 'none', amount: null },
        ],
      });
    });
  });
});

describe('move money', () => {
  const ml = ({
    lineId,
    assigned = 0,
    autoAssigned = 0,
    available = 0,
  }: {
    lineId: string;
    assigned?: number;
    autoAssigned?: number;
    available?: number;
  }) => ({ lineId, assigned, autoAssigned, available });

  it('moveRoom gives what is left, capped by what was assigned, never below 0', () => {
    expect(moveRoom({ line: { assigned: 270, available: 148.61 } })).toBe(148.61);
    expect(moveRoom({ line: { assigned: 20, available: 50 } })).toBe(20);
    expect(moveRoom({ line: { assigned: 300, available: -33.9 } })).toBe(0);
    expect(moveRoom({ line: { assigned: 0, available: 30 } })).toBe(0);
    expect(moveRoom({ line: { assigned: 50, available: 0 } })).toBe(0);
  });

  it('movableLines drops archived lines and keeps the order', () => {
    const lines = [ml({ lineId: 'a' }), ml({ lineId: 'b' }), ml({ lineId: 'c' })];
    expect(movableLines({ lines, archivedIds: new Set(['b']) }).map((line) => line.lineId)).toEqual(['a', 'c']);
  });

  describe('defaultMove', () => {
    const over = ml({ lineId: 'over', assigned: 300, available: -33.9 });

    it('puts a line that is not overspent in From', () => {
      const line = ml({ lineId: 'a', assigned: 100, available: 40 });
      expect(defaultMove({ lines: [line, over], line })).toEqual({ fromId: 'a', toId: null, amount: null });
    });

    it('covers an overspent line from the line with the most to give, first on a tie', () => {
      const lines = [
        over,
        ml({ lineId: 'small', assigned: 50, available: 10 }),
        ml({ lineId: 'big', assigned: 270, available: 148.61 }),
        ml({ lineId: 'tie', assigned: 400, available: 148.61 }),
      ];
      expect(defaultMove({ lines, line: over })).toEqual({ fromId: 'big', toId: 'over', amount: 33.9 });
    });

    it('caps the amount at what the best source can give', () => {
      const lines = [over, ml({ lineId: 'util', assigned: 120, available: 22.76 })];
      expect(defaultMove({ lines, line: over })).toEqual({ fromId: 'util', toId: 'over', amount: 22.76 });
    });

    it('leaves From empty when no other line has anything to give', () => {
      const lines = [over, ml({ lineId: 'rent', assigned: 1400, available: 0 })];
      expect(defaultMove({ lines, line: over })).toEqual({ fromId: null, toId: 'over', amount: 33.9 });
      expect(defaultMove({ lines: [over], line: over })).toEqual({ fromId: null, toId: 'over', amount: 33.9 });
    });
  });

  describe('moveAssignmentsPayload', () => {
    const view = {
      lines: [ml({ lineId: 'from', assigned: 270, available: 148.61 }), ml({ lineId: 'to', assigned: 300 })],
    };

    it('writes both legs as this-period amounts', () => {
      expect(moveAssignmentsPayload({ view, fromId: 'from', toId: 'to', amount: 33.9, decimals: 2 })).toEqual({
        assignments: [
          { lineId: 'from', amount: 236.1 },
          { lineId: 'to', amount: 333.9 },
        ],
      });
    });

    it('takes over the auto-cover amount of the line the money moves to', () => {
      const covered = { lines: [view.lines[0]!, ml({ lineId: 'to', assigned: 300, autoAssigned: 40 })] };

      expect(
        moveAssignmentsPayload({ view: covered, fromId: 'from', toId: 'to', amount: 10, decimals: 2 })?.assignments[1],
      ).toEqual({ lineId: 'to', amount: 350 });
    });

    it('writes nothing when a line is missing, both are the same, or the amount is not positive', () => {
      expect(moveAssignmentsPayload({ view, fromId: 'from', toId: 'gone', amount: 10, decimals: 2 })).toBeNull();
      expect(moveAssignmentsPayload({ view, fromId: 'from', toId: 'from', amount: 10, decimals: 2 })).toBeNull();
      expect(moveAssignmentsPayload({ view, fromId: 'from', toId: 'to', amount: 0, decimals: 2 })).toBeNull();
    });
  });
});
