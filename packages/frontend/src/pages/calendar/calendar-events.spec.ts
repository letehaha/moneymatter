import { CALENDAR_EVENT_KINDS, type CalendarEvent, type RecordId } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { MAX_EVENT_LANES, eventName, eventsOnDay, feedEventsForDay, layoutWeekEvents } from './calendar-events';

const logo = { logoDomain: null, logoInitials: null, logoColor: null, logoIcon: null, logoImageId: null };
const tracker = ({ id, startDate, endDate }: { id: string; startDate: string; endDate: string }): CalendarEvent => ({
  kind: CALENDAR_EVENT_KINDS.tracker,
  trackerId: id as RecordId,
  name: id,
  startDate,
  endDate,
  ...logo,
});
const goalDeadline = ({ id, date }: { id: string; date: string }): CalendarEvent => ({
  kind: CALENDAR_EVENT_KINDS.goalDeadline,
  goalId: id as RecordId,
  name: id,
  percent: null,
  startDate: date,
  endDate: date,
  ...logo,
});

const week = ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10', '2030-01-11', '2030-01-12', '2030-01-13'];

describe('layoutWeekEvents', () => {
  it('merges trackers into one lane, split where the set of running trackers changes', () => {
    const { bars, hiddenCounts } = layoutWeekEvents({
      events: [
        tracker({ id: 'long', startDate: '2030-01-01', endDate: '2030-01-20' }),
        tracker({ id: 'mid', startDate: '2030-01-08', endDate: '2030-01-09' }),
        tracker({ id: 'next', startDate: '2030-01-10', endDate: '2030-01-11' }),
        tracker({ id: 'outside', startDate: '2030-01-14', endDate: '2030-01-15' }),
      ],
      weekKeys: week,
    });

    expect(bars.map(({ events, ...bar }) => ({ ...bar, names: events.map((event) => eventName({ event })) }))).toEqual([
      { names: ['long'], start: 0, end: 0, lane: 0, continuesBefore: true, continuesAfter: false },
      { names: ['long', 'mid'], start: 1, end: 2, lane: 0, continuesBefore: false, continuesAfter: false },
      { names: ['long', 'next'], start: 3, end: 4, lane: 0, continuesBefore: false, continuesAfter: false },
      { names: ['long'], start: 5, end: 6, lane: 0, continuesBefore: false, continuesAfter: true },
    ]);
    expect(hiddenCounts).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('keeps many trackers in one bar and leaves days without a tracker empty', () => {
    const { bars, hiddenCounts } = layoutWeekEvents({
      events: Array.from({ length: 10 }, (_, index) =>
        tracker({ id: `t${index}`, startDate: '2030-01-09', endDate: '2030-01-11' }),
      ),
      weekKeys: week,
    });
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ start: 2, end: 4, lane: 0, continuesBefore: false, continuesAfter: false });
    expect(bars[0]!.events).toHaveLength(10);
    expect(hiddenCounts).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it(`stacks other events under the trackers and counts those past ${MAX_EVENT_LANES} lanes as hidden`, () => {
    const events = [
      ...['a', 'b', 'c'].map((id) => tracker({ id, startDate: '2030-01-09', endDate: '2030-01-10' })),
      ...['g1', 'g2', 'g3'].map((id) => goalDeadline({ id, date: '2030-01-09' })),
      goalDeadline({ id: 'free', date: '2030-01-12' }),
    ];
    const { bars, hiddenCounts } = layoutWeekEvents({ events, weekKeys: week });
    expect(bars.map((bar) => [bar.events.map((event) => eventName({ event })), bar.start, bar.lane])).toEqual([
      [['a', 'b', 'c'], 2, 0],
      [['g1'], 2, 1],
      [['g2'], 2, 2],
      [['free'], 5, 0],
    ]);
    expect(hiddenCounts).toEqual([0, 0, 1, 0, 0, 0, 0]);
    expect(layoutWeekEvents({ events, weekKeys: [] })).toEqual({ bars: [], hiddenCounts: [] });
  });
});

describe('eventsOnDay and feedEventsForDay', () => {
  const events = [
    tracker({ id: 'running', startDate: '2030-01-05', endDate: '2030-01-10' }),
    tracker({ id: 'starts', startDate: '2030-01-09', endDate: '2030-01-09' }),
  ];

  it('lists every event covering the day', () => {
    expect(eventsOnDay({ events, dayKey: '2030-01-09' })).toEqual(events);
    expect(eventsOnDay({ events, dayKey: '2030-01-11' })).toEqual([]);
  });

  it('shows a running event again on the day the feed opens on, and nowhere else, and never one that has ended', () => {
    const ended = tracker({ id: 'ended', startDate: '2030-01-05', endDate: '2030-01-08' });
    expect(feedEventsForDay({ events: [ended, ...events], dayKey: '2030-01-09', isOpeningDay: true })).toEqual(events);
    expect(feedEventsForDay({ events, dayKey: '2030-01-09', isOpeningDay: false })).toEqual([events[1]]);
  });
});
