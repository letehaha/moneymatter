import type { LoanEventApi } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { buildActivityGroups } from './activity-timeline';

const payment = ({ id, time }: { id: string; time: string }) => ({ id, time });
const event = ({ at }: { at: string }): LoanEventApi => ({ type: 'note', at, text: 'note' }) as LoanEventApi;

const PAYMENTS = [
  payment({ id: 'dec', time: '2026-12-01T10:00:00.000Z' }),
  payment({ id: 'nov', time: '2026-11-01T10:00:00.000Z' }),
];
const EVENTS = [event({ at: '2026-06-10T00:00:00.000Z' }), event({ at: '2026-12-05T00:00:00.000Z' })];

describe('buildActivityGroups', () => {
  it('merges payments and events newest first, grouped by month', () => {
    const groups = buildActivityGroups({ payments: PAYMENTS, events: EVENTS, filter: 'all', hasMorePayments: false });

    expect(groups.map((group) => group.key)).toEqual(['2026-12', '2026-11', '2026-06']);
    expect(groups[0]!.items.map((item) => item.kind)).toEqual(['event', 'payment']);
  });

  it('holds back events older than the oldest loaded payment while more pages exist', () => {
    const groups = buildActivityGroups({ payments: PAYMENTS, events: EVENTS, filter: 'all', hasMorePayments: true });

    expect(groups.map((group) => group.key)).toEqual(['2026-12', '2026-11']);
  });

  it('shows every event under the changes filter, whatever is loaded', () => {
    const groups = buildActivityGroups({
      payments: PAYMENTS,
      events: EVENTS,
      filter: 'changes',
      hasMorePayments: true,
    });

    expect(groups.flatMap((group) => group.items.map((item) => item.kind))).toEqual(['event', 'event']);
  });

  it('drops events under the payments filter', () => {
    const groups = buildActivityGroups({
      payments: PAYMENTS,
      events: EVENTS,
      filter: 'payments',
      hasMorePayments: false,
    });

    expect(groups.flatMap((group) => group.items.map((item) => item.kind))).toEqual(['payment', 'payment']);
  });

  it('keeps only the listed payments and no events under the notSplit filter', () => {
    const groups = buildActivityGroups({
      payments: PAYMENTS,
      events: EVENTS,
      filter: 'notSplit',
      hasMorePayments: false,
      notSplitIds: new Set(['nov']),
    });

    expect(groups.flatMap((group) => group.items.map((item) => item.key))).toEqual(['nov']);
  });

  it('shows all events when there are no payments yet', () => {
    const groups = buildActivityGroups({ payments: [], events: EVENTS, filter: 'all', hasMorePayments: false });

    expect(groups).toHaveLength(2);
  });
});
