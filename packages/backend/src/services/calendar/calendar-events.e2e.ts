import {
  CALENDAR_EVENT_KINDS,
  SHARE_PERMISSIONS,
  TAG_REMINDER_FREQUENCIES,
  TAG_REMINDER_TYPES,
  type TagReminderFrequency,
} from '@bt/shared/types';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

const range = { from: '2030-01-01', to: '2030-04-30' };

const remind = async ({
  name,
  frequency,
  dayOfMonth = null,
  isEnabled = true,
}: {
  name: string;
  frequency: TagReminderFrequency | null;
  dayOfMonth?: number | null;
  isEnabled?: boolean;
}) => {
  const tag = await helpers.createTag({ payload: { name, color: '#c0392b' }, raw: true });
  const reminder = await helpers.createTagReminder({
    tagId: tag.id,
    payload: { type: TAG_REMINDER_TYPES.existenceCheck, frequency, dayOfMonth, isEnabled },
    raw: true,
  });
  return { tag, reminder };
};

const reminderEvent = ({
  created: { reminder, tag },
  date,
}: {
  created: Awaited<ReturnType<typeof remind>>;
  date: string;
}) => ({
  kind: CALENDAR_EVENT_KINDS.reminder,
  reminderId: reminder.id,
  reminderType: TAG_REMINDER_TYPES.existenceCheck,
  frequency: reminder.frequency,
  tagId: tag.id,
  tagName: tag.name,
  tagColor: tag.color,
  startDate: date,
  endDate: date,
});

describe('GET /calendar/events', () => {
  it('returns goal deadlines, dated trackers and scheduled reminder checks in the range', async () => {
    expect((await helpers.getCalendarEvents({ from: '2030-02-01', to: '2030-01-01' })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );
    expect((await helpers.getCalendarEvents({ from: '2030-01-01', to: '2031-01-02' })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );
    expect((await helpers.getCalendarEvents({ from: '2030-01-01', to: '2031-01-01' })).statusCode).toBe(200);
    expect(await helpers.getCalendarEvents({ ...range, raw: true })).toEqual({ events: [] });

    const savings = await helpers.createAccount({
      payload: helpers.buildAccountPayload({ initialBalance: 250 }),
      raw: true,
    });
    const goal = await helpers.createGoal({
      payload: {
        accounts: [{ accountId: savings.id, sharePercent: 100 }],
        name: 'New laptop',
        targetAmount: 1000,
        targetDate: '2030-02-15',
        logoInitials: 'NL',
        logoColor: '#2f6fde',
      },
      raw: true,
    });
    await helpers.createGoal({ payload: { name: 'Later', targetDate: '2030-05-01' }, raw: true });
    await helpers.createGoal({ payload: { name: 'Undated' }, raw: true });
    const archivedGoal = await helpers.createGoal({
      payload: { name: 'Archived', targetDate: '2030-02-20' },
      raw: true,
    });
    await helpers.updateGoal({ goalId: archivedGoal.id, payload: { status: 'archived' }, raw: true });

    const pausedGoal = await helpers.createGoal({ payload: { name: 'Paused', targetDate: '2030-03-20' }, raw: true });
    await helpers.updateGoal({ goalId: pausedGoal.id, payload: { status: 'paused' }, raw: true });

    const tracker = await helpers.createTracker({
      name: 'Holidays',
      startDate: '2029-12-20T00:00:00.000Z',
      endDate: '2030-01-10T23:59:59.999Z',
      raw: true,
    });
    const endsOnFrom = await helpers.createTracker({
      name: 'Ends on from',
      startDate: '2029-12-28T00:00:00.000Z',
      endDate: '2030-01-01T23:59:59.999Z',
      raw: true,
    });
    await helpers.createTracker({
      name: 'After range',
      startDate: '2030-05-01T00:00:00.000Z',
      endDate: '2030-05-10T23:59:59.999Z',
      raw: true,
    });
    await helpers.createTracker({ name: 'Undated', raw: true });
    const archivedTracker = await helpers.createTracker({
      name: 'Archived',
      startDate: '2030-03-01T00:00:00.000Z',
      endDate: '2030-03-05T23:59:59.999Z',
      raw: true,
    });
    await helpers.archiveTracker({ id: archivedTracker.id, isArchived: true, raw: true });

    const quarterly = await remind({ name: 'Taxes', frequency: TAG_REMINDER_FREQUENCIES.quarterly, dayOfMonth: 31 });
    const yearly = await remind({ name: 'Insurance', frequency: TAG_REMINDER_FREQUENCIES.yearly });
    const monthly = await remind({ name: 'Rent', frequency: TAG_REMINDER_FREQUENCIES.monthly, dayOfMonth: 15 });
    await remind({ name: 'Daily', frequency: TAG_REMINDER_FREQUENCIES.daily });
    await remind({ name: 'Realtime', frequency: null });
    await remind({ name: 'Disabled', frequency: TAG_REMINDER_FREQUENCIES.monthly, dayOfMonth: 5, isEnabled: false });

    const { events } = await helpers.getCalendarEvents({ ...range, raw: true });
    expect(events).toEqual([
      expect.objectContaining({
        kind: CALENDAR_EVENT_KINDS.tracker,
        trackerId: tracker.id,
        name: 'Holidays',
        startDate: '2029-12-20',
        endDate: '2030-01-10',
      }),
      expect.objectContaining({
        kind: CALENDAR_EVENT_KINDS.tracker,
        trackerId: endsOnFrom.id,
        startDate: '2029-12-28',
        endDate: '2030-01-01',
      }),
      reminderEvent({ created: yearly, date: '2030-01-01' }),
      reminderEvent({ created: monthly, date: '2030-01-15' }),
      reminderEvent({ created: quarterly, date: '2030-01-31' }),
      {
        kind: CALENDAR_EVENT_KINDS.goalDeadline,
        goalId: goal.id,
        name: 'New laptop',
        percent: 25,
        startDate: '2030-02-15',
        endDate: '2030-02-15',
        logoDomain: null,
        logoInitials: 'NL',
        logoColor: '#2f6fde',
        logoIcon: null,
        logoImageId: null,
      },
      reminderEvent({ created: monthly, date: '2030-02-15' }),
      reminderEvent({ created: monthly, date: '2030-03-15' }),
      expect.objectContaining({
        kind: CALENDAR_EVENT_KINDS.goalDeadline,
        goalId: pausedGoal.id,
        startDate: '2030-03-20',
        endDate: '2030-03-20',
      }),
      reminderEvent({ created: monthly, date: '2030-04-15' }),
      reminderEvent({ created: quarterly, date: '2030-04-30' }),
    ]);

    const weekly = await remind({ name: 'Groceries', frequency: TAG_REMINDER_FREQUENCIES.weekly });
    const weeklyDates = async ({ from, to }: { from: string; to: string }) =>
      (await helpers.getCalendarEvents({ from, to, raw: true })).events.flatMap((event) =>
        event.kind === CALENDAR_EVENT_KINDS.reminder && event.reminderId === weekly.reminder.id
          ? [event.startDate]
          : [],
      );
    expect(await weeklyDates({ from: '2030-01-01', to: '2030-01-14' })).toEqual(['2030-01-07', '2030-01-14']);
    expect(await weeklyDates({ from: helpers.dayKey({ daysAgo: 60 }), to: helpers.dayKey({ daysAgo: 2 }) })).toEqual(
      [],
    );

    const stranger = await helpers.provisionSecondUserWithBaseCurrency();
    await helpers.shareTrackerWith({ trackerId: tracker.id, recipient: stranger, permission: SHARE_PERMISSIONS.read });
    const strangerView = await helpers.asUser({
      cookies: stranger.cookies,
      fn: () => helpers.getCalendarEvents({ ...range, raw: true }),
    });
    expect(strangerView.events).toEqual([
      expect.objectContaining({ kind: CALENDAR_EVENT_KINDS.tracker, trackerId: tracker.id, startDate: '2029-12-20' }),
    ]);

    await helpers.patchUserSettings({ patch: { timezone: 'Asia/Tokyo' }, raw: true });
    const tokyoTracker = await helpers.createTracker({
      name: 'Tokyo',
      startDate: '2030-03-01T15:00:00.000Z',
      endDate: '2030-03-03T14:59:59.999Z',
      raw: true,
    });
    const tokyo = await helpers.getCalendarEvents({ from: '2030-03-02', to: '2030-03-02', raw: true });
    expect(tokyo.events).toEqual([
      expect.objectContaining({ trackerId: tokyoTracker.id, startDate: '2030-03-02', endDate: '2030-03-03' }),
    ]);
  });
});
