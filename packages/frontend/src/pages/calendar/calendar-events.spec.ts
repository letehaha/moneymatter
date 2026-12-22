import { CALENDAR_EVENT_KINDS, type CalendarEvent, type RecordId } from '@bt/shared/types';
import { describe, expect, it } from 'vitest';

import { MAX_EVENT_LANES, eventsOnDay, feedEventsForDay, layoutWeekEvents } from './calendar-events';

const logo = { logoDomain: null, logoInitials: null, logoColor: null, logoIcon: null, logoImageId: null };
const tracker = ({ id, startDate, endDate }: { id: string; startDate: string; endDate: string }): CalendarEvent => ({
  kind: CALENDAR_EVENT_KINDS.tracker,
  trackerId: id as RecordId,
  name: id,
  startDate,
  endDate,
  ...logo,
});

const week = ['2030-01-07', '2030-01-08', '2030-01-09', '2030-01-10', '2030-01-11', '2030-01-12', '2030-01-13'];

describe('layoutWeekEvents', () => {
  it('clips events to the week, marks continuations and stacks overlaps into lanes', () => {
    const { bars, hiddenCounts } = layoutWeekEvents({
      events: [
        tracker({ id: 'long', startDate: '2030-01-01', endDate: '2030-01-20' }),
        tracker({ id: 'mid', startDate: '2030-01-08', endDate: '2030-01-09' }),
        tracker({ id: 'late', startDate: '2030-01-11', endDate: '2030-01-11' }),
        tracker({ id: 'outside', startDate: '2030-01-14', endDate: '2030-01-15' }),
      ],
      weekKeys: week,
    });

    expect(
      bars.map(({ key, start, end, lane, continuesBefore, continuesAfter }) => ({
        key,
        start,
        end,
        lane,
        continuesBefore,
        continuesAfter,
      })),
    ).toEqual([
      { key: 'tracker:long:2030-01-01', start: 0, end: 6, lane: 0, continuesBefore: true, continuesAfter: true },
      { key: 'tracker:mid:2030-01-08', start: 1, end: 2, lane: 1, continuesBefore: false, continuesAfter: false },
      { key: 'tracker:late:2030-01-11', start: 4, end: 4, lane: 1, continuesBefore: false, continuesAfter: false },
    ]);
    expect(hiddenCounts).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it(`counts events past ${MAX_EVENT_LANES} lanes as hidden on each of their days in the week`, () => {
    const events = [
      ...['a', 'b', 'c'].map((id) => tracker({ id, startDate: '2030-01-09', endDate: '2030-01-12' })),
      tracker({ id: 'd', startDate: '2030-01-10', endDate: '2030-01-11' }),
      tracker({ id: 'e', startDate: '2030-01-11', endDate: '2030-01-20' }),
    ];
    const { bars, hiddenCounts } = layoutWeekEvents({ events, weekKeys: week });
    expect(bars.map((bar) => bar.lane)).toEqual([0, 1, 2]);
    expect(hiddenCounts).toEqual([0, 0, 0, 1, 2, 1, 1]);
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
