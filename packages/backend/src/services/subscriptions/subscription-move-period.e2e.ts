import {
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_PERIOD_STATUSES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
} from '@bt/shared/types';
import { toUtcDateString, toZonedDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import SubscriptionPeriodNotifications from '@models/subscription-period-notifications.model';
import { addUtcDays } from '@services/budget-plans/date-ranges';
import * as helpers from '@tests/helpers';

const daysFromToday = ({ days }: { days: number }) => addUtcDays({ date: toUtcDateString(new Date()), days });

/** Every 30 days, so the dates around a payment don't depend on the month the test runs in. */
const bill = {
  name: 'Rent',
  expectedAmount: 100,
  expectedCurrencyCode: global.BASE_CURRENCY_CODE,
  startDate: daysFromToday({ days: -60 }),
  frequency: SUBSCRIPTION_FREQUENCIES.custom,
  intervalUnit: SUBSCRIPTION_INTERVAL_UNITS.day,
  intervalCount: 30,
};

const sentPresets = async ({ periodId }: { periodId: string }) =>
  (await SubscriptionPeriodNotifications.findAll({ where: { periodId } }))
    .map(({ remindBeforePreset }) => remindBeforePreset)
    .toSorted();

describe('POST /subscriptions/:id/periods/:periodId/move', () => {
  it('moves one open payment without moving the schedule, keeps reminders in step, and refuses days that would reorder it', async () => {
    const sub = await helpers.createSubscription({ ...bill, dueDate: daysFromToday({ days: 20 }), raw: true });
    const period = await helpers.getOpenSubscriptionPeriod({ id: sub.id });
    const move = ({ dueDate, periodId = period.id }: { dueDate: string; periodId?: string }) =>
      helpers.moveSubscriptionPeriod({ id: sub.id, periodId, dueDate });

    for (const dueDate of [daysFromToday({ days: -1 }), daysFromToday({ days: 50 }), 'not-a-date']) {
      expect((await move({ dueDate })).statusCode).toBe(ERROR_CODES.ValidationError);
    }
    const unknownPeriod = await move({
      dueDate: daysFromToday({ days: 10 }),
      periodId: '01900000-0000-7000-8000-000000000000',
    });
    expect(unknownPeriod.statusCode).toBe(ERROR_CODES.NotFoundError);

    const earlier = helpers.extractResponse(await move({ dueDate: daysFromToday({ days: 10 }) }));
    expect(earlier).toMatchObject({
      dueDate: daysFromToday({ days: 10 }),
      nominalDueDate: daysFromToday({ days: 20 }),
    });

    const listed = (await helpers.getSubscriptions({ raw: true })).find(({ id }) => id === sub.id);
    expect(listed).toMatchObject({ nextDueDate: daysFromToday({ days: 10 }) });
    const projected = await helpers.getSubscriptionOccurrences({
      from: daysFromToday({ days: 0 }),
      to: daysFromToday({ days: 55 }),
      raw: true,
    });
    expect(projected.map(({ date }) => date)).toEqual([daysFromToday({ days: 10 }), daysFromToday({ days: 50 })]);

    // The payment can't outlive the schedule.
    await helpers.updateSubscription({ id: sub.id, endDate: daysFromToday({ days: 30 }), raw: true });
    expect((await move({ dueDate: daysFromToday({ days: 31 }) })).statusCode).toBe(ERROR_CODES.ValidationError);
    await helpers.updateSubscription({ id: sub.id, endDate: null, raw: true });

    // A second move keeps the original schedule date, and moving back clears it.
    expect(helpers.extractResponse(await move({ dueDate: daysFromToday({ days: 49 }) }))).toMatchObject({
      dueDate: daysFromToday({ days: 49 }),
      nominalDueDate: daysFromToday({ days: 20 }),
    });
    expect(helpers.extractResponse(await move({ dueDate: daysFromToday({ days: 20 }) }))).toMatchObject({
      dueDate: daysFromToday({ days: 20 }),
      nominalDueDate: null,
    });

    await move({ dueDate: daysFromToday({ days: 10 }) });
    await helpers.markSubscriptionPeriodPaid({ id: sub.id, periodId: period.id, raw: true });
    expect((await move({ dueDate: daysFromToday({ days: 15 }) })).statusCode).toBe(ERROR_CODES.ConflictError);

    const next = await helpers.getOpenSubscriptionPeriod({ id: sub.id });
    expect(next).toMatchObject({ dueDate: daysFromToday({ days: 50 }), nominalDueDate: null });
    // Today is free, but the previous payment is due after it.
    expect((await move({ dueDate: daysFromToday({ days: 10 }), periodId: next.id })).statusCode).toBe(
      ERROR_CODES.ValidationError,
    );
    expect((await move({ dueDate: daysFromToday({ days: 11 }), periodId: next.id })).statusCode).toBe(200);

    const late = await helpers.createSubscription({
      ...bill,
      name: 'Late rent',
      remindBefore: ['0_days', '3_days', '1_week'],
      dueDate: daysFromToday({ days: -5 }),
      raw: true,
    });
    const latePeriod = await helpers.getOpenSubscriptionPeriod({ id: late.id });
    expect(latePeriod.status).toBe(SUBSCRIPTION_PERIOD_STATUSES.overdue);
    await SubscriptionPeriodNotifications.create({ periodId: latePeriod.id, remindBeforePreset: '0_days' });
    const moveLate = ({ dueDate }: { dueDate: string }) =>
      helpers.moveSubscriptionPeriod({ id: late.id, periodId: latePeriod.id, dueDate, raw: true });

    expect((await moveLate({ dueDate: daysFromToday({ days: 3 }) })).status).toBe(
      SUBSCRIPTION_PERIOD_STATUSES.upcoming,
    );
    // Only the week-before day has passed. The 3-day one is today, so it still goes out.
    expect(await sentPresets({ periodId: latePeriod.id })).toEqual(['1_week']);

    await helpers.updateSubscription({ id: late.id, name: 'Renamed', raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: late.id })).dueDate).toBe(daysFromToday({ days: 3 }));

    // A past planned date is still allowed: it undoes the move, and no old reminder goes out again.
    expect(await moveLate({ dueDate: daysFromToday({ days: -5 }) })).toMatchObject({
      status: SUBSCRIPTION_PERIOD_STATUSES.overdue,
      nominalDueDate: null,
    });
    expect(await sentPresets({ periodId: latePeriod.id })).toEqual(['0_days', '1_week', '3_days']);

    await moveLate({ dueDate: daysFromToday({ days: 3 }) });
    await helpers.updateSubscription({ id: late.id, weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before, raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: late.id })).dueDate < daysFromToday({ days: 0 })).toBe(true);
    expect(await sentPresets({ periodId: latePeriod.id })).toEqual(['0_days', '1_week', '3_days']);

    // Today is the user's day. Last, because it moves every later "today" in this test.
    const zoned = await helpers.createSubscription({ ...bill, dueDate: daysFromToday({ days: 20 }), raw: true });
    const { id: periodId } = await helpers.getOpenSubscriptionPeriod({ id: zoned.id });
    const timezone = new Date().getUTCHours() >= 11 ? 'Pacific/Kiritimati' : 'Etc/GMT+12';
    await helpers.patchUserSettings({ patch: { timezone } });
    const localToday = toZonedDateString({ date: new Date(), timezone });
    const yesterday = await helpers.moveSubscriptionPeriod({
      id: zoned.id,
      periodId,
      dueDate: addUtcDays({ date: localToday, days: -1 }),
    });
    expect(yesterday.statusCode).toBe(ERROR_CODES.ValidationError);
    expect(
      await helpers.moveSubscriptionPeriod({ id: zoned.id, periodId, dueDate: localToday, raw: true }),
    ).toMatchObject({ dueDate: localToday, status: SUBSCRIPTION_PERIOD_STATUSES.upcoming });
  });
});

describe('Monthly subscriptions on the last day of the month', () => {
  it('follows month lengths, survives unrelated edits and turns off again', async () => {
    const monthly = {
      ...bill,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      intervalUnit: undefined,
      intervalCount: undefined,
      dueDate: '2027-02-28',
    };
    for (const anchorDay of [15, 30]) {
      const mismatch = await helpers.createSubscription({ ...monthly, anchorDay });
      expect(mismatch.statusCode).toBe(ERROR_CODES.ValidationError);
    }

    const sub = await helpers.createSubscription({ ...monthly, anchorDay: 31, raw: true });
    expect(sub.anchorDay).toBe(31);

    const renamed = await helpers.updateSubscription({ id: sub.id, name: 'Renamed', dueDate: '2027-02-28', raw: true });
    expect(renamed.anchorDay).toBe(31);

    await helpers.payOpenSubscriptionPeriod({ id: sub.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: sub.id })).dueDate).toBe('2027-03-31');

    const off = await helpers.updateSubscription({ id: sub.id, anchorDay: null, raw: true });
    expect(off.anchorDay).toBe(28);
    expect((await helpers.getOpenSubscriptionPeriod({ id: sub.id })).dueDate).toBe('2027-03-28');

    await helpers.updateSubscription({ id: sub.id, anchorDay: 31, raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: sub.id })).dueDate).toBe('2027-03-31');

    // A new due date gives the day again.
    const rescheduled = await helpers.updateSubscription({ id: sub.id, dueDate: '2027-06-30', raw: true });
    expect(rescheduled.anchorDay).toBe(30);
    // The last payment was in February, but the payment stays in the month it was rescheduled to.
    await helpers.updateSubscription({ id: sub.id, anchorDay: 31, raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: sub.id })).dueDate).toBe('2027-06-30');
    await helpers.payOpenSubscriptionPeriod({ id: sub.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: sub.id })).dueDate).toBe('2027-07-31');
  });
});
