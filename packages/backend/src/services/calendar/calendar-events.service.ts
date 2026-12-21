import { getGoalProgress } from '@bt/shared/goals/goal-math';
import {
  CALENDAR_EVENT_KINDS,
  CALENDAR_REMINDER_FREQUENCIES,
  type CalendarEvent,
  type CalendarEventsResponse,
  type CalendarGoalDeadlineEvent,
  type CalendarReminderEvent,
  type CalendarTrackerEvent,
  GOAL_STATUSES_HOLDING_SHARES,
  TRACKER_STATUSES,
} from '@bt/shared/types';
import { toZonedDateString } from '@common/utils/date';
import Goals from '@models/goals.model';
import TagReminders from '@models/tag-reminders.model';
import Tags from '@models/tags.model';
import Trackers from '@models/trackers.model';
import { serializeLogoFields } from '@root/serializers/logo-fields.serializer';
import { addUtcDays, utcInstant } from '@services/budget-plans/date-ranges';
import { loadGoalsWithInsights } from '@services/goals/get-goals';
import { getSharedTrackersForUser } from '@services/sharing/get-shared-trackers.service';
import { shouldCheckReminderToday } from '@services/tag-reminders/check-reminders';
import { Op } from 'sequelize';

interface RangeParams {
  userId: number;
  from: string;
  to: string;
}

const goalDeadlineEvents = async ({ userId, from, to }: RangeParams): Promise<CalendarGoalDeadlineEvent[]> => {
  const due = await Goals.findAll({
    where: { userId, status: GOAL_STATUSES_HOLDING_SHARES, targetDate: { [Op.between]: [from, to] } },
    attributes: ['id'],
  });
  if (!due.length) return [];

  const goals = await loadGoalsWithInsights({ userId, goalIds: due.map(({ id }) => id) });
  return goals.flatMap((goal) => {
    if (!goal.targetDate) return [];
    return [
      {
        kind: CALENDAR_EVENT_KINDS.goalDeadline,
        goalId: goal.id,
        name: goal.name,
        percent: getGoalProgress({ targetAmount: goal.targetAmount, insights: goal.insights })?.percent ?? null,
        startDate: goal.targetDate,
        endDate: goal.targetDate,
        ...serializeLogoFields({ entity: goal }),
      },
    ];
  });
};

const trackerEvents = async ({
  userId,
  from,
  to,
  timezone,
}: RangeParams & { timezone: string }): Promise<CalendarTrackerEvent[]> => {
  const where = {
    status: { [Op.ne]: TRACKER_STATUSES.archived },
    startDate: { [Op.ne]: null },
    endDate: { [Op.ne]: null },
  };
  const [owned, shared] = await Promise.all([
    Trackers.findAll({ where: { userId, ...where } }),
    getSharedTrackersForUser({ userId, where }),
  ]);

  // ponytail: overlap is checked after load, since a user has a handful of dated trackers.
  return [...owned, ...shared].flatMap((tracker) => {
    if (!tracker.startDate || !tracker.endDate) return [];
    const startDate = toZonedDateString({ date: tracker.startDate, timezone });
    const endDate = toZonedDateString({ date: tracker.endDate, timezone });
    if (startDate > to || endDate < from) return [];
    return [
      {
        kind: CALENDAR_EVENT_KINDS.tracker,
        trackerId: tracker.id,
        name: tracker.name,
        startDate,
        endDate,
        ...serializeLogoFields({ entity: tracker }),
      },
    ];
  });
};

const reminderEvents = async ({
  userId,
  from,
  to,
  timezone,
}: RangeParams & { timezone: string }): Promise<CalendarReminderEvent[]> => {
  const reminders = await TagReminders.findAll({
    where: { userId, isEnabled: true, frequency: [...CALENDAR_REMINDER_FREQUENCIES] },
    include: [{ model: Tags, as: 'tag', attributes: ['id', 'name', 'color'] }],
  });
  const scheduled = reminders.flatMap((reminder) => {
    const frequency = CALENDAR_REMINDER_FREQUENCIES.find((option) => option === reminder.frequency);
    if (!frequency) return [];
    return [{ reminder, frequency, createdKey: toZonedDateString({ date: reminder.createdAt, timezone }) }];
  });

  const events: CalendarReminderEvent[] = [];
  for (let date = from; date <= to; date = addUtcDays({ date, days: 1 })) {
    const localNow = utcInstant({ date });
    for (const { reminder, frequency, createdKey } of scheduled) {
      if (date < createdKey || !shouldCheckReminderToday({ reminder, localNow })) continue;
      events.push({
        kind: CALENDAR_EVENT_KINDS.reminder,
        reminderId: reminder.id,
        reminderType: reminder.type,
        frequency,
        tagId: reminder.tag.id,
        tagName: reminder.tag.name,
        tagColor: reminder.tag.color,
        startDate: date,
        endDate: date,
      });
    }
  }
  return events;
};

const eventId = ({ event }: { event: CalendarEvent }) => {
  if (event.kind === CALENDAR_EVENT_KINDS.goalDeadline) return event.goalId;
  if (event.kind === CALENDAR_EVENT_KINDS.tracker) return event.trackerId;
  return event.reminderId;
};

export const getCalendarEvents = async ({
  userId,
  from,
  to,
  timezone,
}: RangeParams & { timezone: string }): Promise<CalendarEventsResponse> => {
  const groups = await Promise.all([
    goalDeadlineEvents({ userId, from, to }),
    trackerEvents({ userId, from, to, timezone }),
    reminderEvents({ userId, from, to, timezone }),
  ]);
  const events: CalendarEvent[] = groups.flat();
  return {
    events: events.toSorted(
      (a, b) =>
        a.startDate.localeCompare(b.startDate) ||
        a.kind.localeCompare(b.kind) ||
        eventId({ event: a }).localeCompare(eventId({ event: b })),
    ),
  };
};
