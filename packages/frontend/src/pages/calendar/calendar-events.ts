import { CALENDAR_EVENT_KINDS, type CalendarEvent, type CalendarLayer } from '@bt/shared/types';
import { ActivityIcon, BellIcon, FlagIcon } from '@lucide/vue';
import { isEqual, partition } from 'lodash-es';
import type { Component } from 'vue';

export const MAX_EVENT_LANES = 3;
export const EVENT_LANE_HEIGHT = 20;
export const EVENT_LANE_GAP = 2;
/** Where the first bar starts in a day cell: its top padding, day number and the gap below it. */
export const EVENT_BAR_TOP = 36;

export const EVENT_LAYER: Record<CalendarEvent['kind'], CalendarLayer> = {
  [CALENDAR_EVENT_KINDS.goalDeadline]: 'goalDeadlines',
  [CALENDAR_EVENT_KINDS.tracker]: 'trackers',
  [CALENDAR_EVENT_KINDS.reminder]: 'reminders',
};

/** `tint` backs bars and tiles, `fill` marks dots and strips, `icon` colors the glyph. */
export const EVENT_KIND_STYLE: Record<
  CalendarEvent['kind'],
  { glyph: Component; tint: string; fill: string; icon: string }
> = {
  [CALENDAR_EVENT_KINDS.goalDeadline]: {
    glyph: FlagIcon,
    tint: 'bg-tile-teal/15',
    fill: 'bg-tile-teal',
    icon: 'text-tile-teal',
  },
  [CALENDAR_EVENT_KINDS.tracker]: {
    glyph: ActivityIcon,
    tint: 'bg-tile-blue/15',
    fill: 'bg-tile-blue',
    icon: 'text-tile-blue',
  },
  [CALENDAR_EVENT_KINDS.reminder]: {
    glyph: BellIcon,
    tint: 'bg-tile-orange/15',
    fill: 'bg-tile-orange',
    icon: 'text-tile-orange',
  },
};

const sourceId = ({ event }: { event: CalendarEvent }) => {
  if (event.kind === CALENDAR_EVENT_KINDS.goalDeadline) return event.goalId;
  if (event.kind === CALENDAR_EVENT_KINDS.tracker) return event.trackerId;
  return event.reminderId;
};

export const eventKey = ({ event }: { event: CalendarEvent }) =>
  `${event.kind}:${sourceId({ event })}:${event.startDate}`;

export const eventName = ({ event }: { event: CalendarEvent }) =>
  event.kind === CALENDAR_EVENT_KINDS.reminder ? event.tagName : event.name;

export const eventsOnDay = ({ events, dayKey }: { events: CalendarEvent[]; dayKey: string }) =>
  events.filter((event) => event.startDate <= dayKey && event.endDate >= dayKey);

/** A feed lists an event on its first day, and one running by then also on the day the feed opens on. */
export const feedEventsForDay = ({
  events,
  dayKey,
  isOpeningDay,
}: {
  events: CalendarEvent[];
  dayKey: string;
  isOpeningDay: boolean;
}) =>
  events.filter(
    (event) => event.startDate === dayKey || (isOpeningDay && event.startDate < dayKey && event.endDate >= dayKey),
  );

export interface WeekEventBar {
  /** Only a tracker bar holds more than one. */
  events: [CalendarEvent, ...CalendarEvent[]];
  /** Column indexes within the week, inclusive. */
  start: number;
  end: number;
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** All trackers share the top lane: one bar per run of days covered by the same trackers. */
const layoutWeekTrackers = ({ trackers, weekKeys }: { trackers: CalendarEvent[]; weekKeys: string[] }) => {
  const bars: WeekEventBar[] = [];
  weekKeys.forEach((dayKey, column) => {
    const [first, ...rest] = eventsOnDay({ events: trackers, dayKey });
    if (!first) return;
    const events: WeekEventBar['events'] = [first, ...rest];
    const continuesAfter = column === weekKeys.length - 1 && events.some((event) => event.endDate > dayKey);
    const previous = bars.at(-1);
    if (previous && isEqual(previous.events, events)) {
      previous.end = column;
      previous.continuesAfter = continuesAfter;
      return;
    }
    const continuesBefore = column === 0 && events.some((event) => event.startDate < dayKey);
    bars.push({ events, start: column, end: column, lane: 0, continuesBefore, continuesAfter });
  });
  return bars;
};

/** One week row's bars, each clipped to the week. Events other than trackers stack into the first free lane; past `MAX_EVENT_LANES` they are only counted. */
export const layoutWeekEvents = ({
  events,
  weekKeys,
}: {
  events: CalendarEvent[];
  /** Consecutive `yyyy-MM-dd` days of the row. */
  weekKeys: string[];
}): {
  bars: WeekEventBar[];
  /** Events without a bar on each day, by column index. */
  hiddenCounts: number[];
} => {
  const first = weekKeys[0];
  const last = weekKeys.at(-1);
  if (!first || !last) return { bars: [], hiddenCounts: [] };

  const [trackers, otherEvents] = partition(events, (event) => event.kind === CALENDAR_EVENT_KINDS.tracker);
  const bars = layoutWeekTrackers({ trackers, weekKeys });
  const hiddenCounts = weekKeys.map(() => 0);
  const inWeek = otherEvents
    .filter((event) => event.startDate <= last && event.endDate >= first)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
  for (const event of inWeek) {
    const continuesBefore = event.startDate < first;
    const continuesAfter = event.endDate > last;
    const start = continuesBefore ? 0 : weekKeys.indexOf(event.startDate);
    const end = continuesAfter ? weekKeys.length - 1 : weekKeys.indexOf(event.endDate);
    let lane = 0;
    while (bars.some((bar) => bar.lane === lane && bar.start <= end && bar.end >= start)) lane += 1;
    if (lane >= MAX_EVENT_LANES) {
      for (let column = start; column <= end; column += 1) hiddenCounts[column]! += 1;
      continue;
    }
    bars.push({ events: [event], start, end, lane, continuesBefore, continuesAfter });
  }
  return { bars, hiddenCounts };
};
