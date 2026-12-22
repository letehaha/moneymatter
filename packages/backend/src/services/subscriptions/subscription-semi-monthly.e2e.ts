import { SUBSCRIPTION_FREQUENCIES, SUBSCRIPTION_WEEKEND_SHIFTS } from '@bt/shared/types';
import { toUtcDateString } from '@common/utils/date';
import { describe, expect, it } from '@jest/globals';
import { ERROR_CODES } from '@js/errors';
import * as helpers from '@tests/helpers';

// 2027: Jan 15 Fri, Jan 31 Sun, Feb 1 Mon, Feb 10 Wed, Feb 15 Mon, Feb 28 Sun.
const DAY_MS = 86_400_000;
const plusDays = ({ date, days }: { date: string; days: number }) =>
  toUtcDateString(new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS));

/** The first Saturday at least two days ahead whose day of month exists in every month. */
const upcomingSaturday = () => {
  let date = plusDays({ date: toUtcDateString(new Date()), days: 2 });
  while (new Date(`${date}T00:00:00.000Z`).getUTCDay() !== 6 || Number(date.slice(8, 10)) > 28) {
    date = plusDays({ date, days: 1 });
  }
  return date;
};

const paycheck = {
  name: 'Salary',
  expectedAmount: 1000,
  expectedCurrencyCode: global.BASE_CURRENCY_CODE,
  startDate: '2027-01-01',
  frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
  anchorDay: 15,
  secondAnchorDay: 31,
};

describe('Semi-monthly subscriptions and the weekend move', () => {
  it('validates the days, moves weekend dates without dragging the schedule, and realigns on edits', async () => {
    // Validation on create.
    const missing = await helpers.createSubscription({ ...paycheck, secondAnchorDay: null });
    expect(missing.statusCode).toBe(ERROR_CODES.ValidationError);

    const tooClose = await helpers.createSubscription({ ...paycheck, anchorDay: 1, secondAnchorDay: 5 });
    expect(tooClose.statusCode).toBe(ERROR_CODES.ValidationError);

    const onMonthly = await helpers.createSubscription({
      ...paycheck,
      anchorDay: undefined,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
    });
    expect(onMonthly.statusCode).toBe(ERROR_CODES.ValidationError);

    // A monthly month-end payment moves to Friday and returns to the 31st.
    const monthly = await helpers.createSubscription({
      ...paycheck,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      anchorDay: undefined,
      secondAnchorDay: undefined,
      dueDate: '2027-01-31',
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      raw: true,
    });
    const switchedWithoutDays = await helpers.updateSubscription({
      id: monthly.id,
      frequency: SUBSCRIPTION_FREQUENCIES.semiMonthly,
    });
    expect(switchedWithoutDays.statusCode).toBe(ERROR_CODES.ValidationError);

    const anchorDayOnMonthly = await helpers.updateSubscription({ id: monthly.id, anchorDay: 5 });
    expect(anchorDayOnMonthly.statusCode).toBe(ERROR_CODES.ValidationError);

    expect((await helpers.getOpenSubscriptionPeriod({ id: monthly.id })).dueDate).toBe('2027-01-29');
    await helpers.payOpenSubscriptionPeriod({ id: monthly.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: monthly.id })).dueDate).toBe('2027-02-26');
    await helpers.payOpenSubscriptionPeriod({ id: monthly.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: monthly.id })).dueDate).toBe('2027-03-31');

    // The 15th and the last day, moved to Friday.
    const created = await helpers.createSubscription({
      ...paycheck,
      // Snaps onto the next of the two days.
      dueDate: '2027-01-10',
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      raw: true,
    });
    expect(created).toMatchObject({ anchorDay: 15, secondAnchorDay: 31, weekendShift: 'before' });

    // A partial day update is checked against the stored other day; 1 and 31 sit one day apart across the month end.
    const secondTooClose = await helpers.updateSubscription({ id: created.id, secondAnchorDay: 20 });
    expect(secondTooClose.statusCode).toBe(ERROR_CODES.ValidationError);
    const wrapsTooClose = await helpers.updateSubscription({ id: created.id, anchorDay: 1 });
    expect(wrapsTooClose.statusCode).toBe(ERROR_CODES.ValidationError);

    expect(await helpers.getOpenSubscriptionPeriod({ id: created.id })).toMatchObject({
      dueDate: '2027-01-15',
      nominalDueDate: null,
    });

    await helpers.payOpenSubscriptionPeriod({ id: created.id });
    // Sun Jan 31 → Fri Jan 29.
    expect(await helpers.getOpenSubscriptionPeriod({ id: created.id })).toMatchObject({
      dueDate: '2027-01-29',
      nominalDueDate: '2027-01-31',
    });

    const listItem = (await helpers.getSubscriptions({ raw: true })).find((s) => s.id === created.id);
    expect(listItem).toMatchObject({
      nextDueDate: '2027-01-29',
      currentPeriod: { dueDate: '2027-01-29', nominalDueDate: '2027-01-31' },
    });

    await helpers.payOpenSubscriptionPeriod({ id: created.id });
    // Steps from Jan 31, not from the moved Jan 29.
    expect((await helpers.getOpenSubscriptionPeriod({ id: created.id })).dueDate).toBe('2027-02-15');

    // Turning the move off leaves Mon Feb 15 alone and never reopens the Jan 31 paid on Jan 29.
    await helpers.updateSubscription({ id: created.id, weekendShift: null, raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: created.id })).dueDate).toBe('2027-02-15');

    await helpers.payOpenSubscriptionPeriod({ id: created.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: created.id })).dueDate).toBe('2027-02-28');

    // Realigns the open period when the weekend move or the days change.
    const realigned = await helpers.createSubscription({
      ...paycheck,
      dueDate: '2027-01-15',
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      raw: true,
    });
    await helpers.payOpenSubscriptionPeriod({ id: realigned.id });
    expect((await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).dueDate).toBe('2027-01-29');

    await helpers.updateSubscription({
      id: realigned.id,
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.after,
      raw: true,
    });
    expect((await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).dueDate).toBe('2027-02-01');

    await helpers.updateSubscription({ id: realigned.id, weekendShift: null, raw: true });
    expect(await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).toMatchObject({
      dueDate: '2027-01-31',
      nominalDueDate: null,
    });

    // The 1st and the 15th: the next date after the paid Jan 15 is Feb 1.
    await helpers.updateSubscription({ id: realigned.id, anchorDay: 1, secondAnchorDay: 15, raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).dueDate).toBe('2027-02-01');

    // The edit form re-sends the stored due date; that alone moves nothing.
    await helpers.updateSubscription({ id: realigned.id, dueDate: '2027-01-15', raw: true });
    expect((await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).dueDate).toBe('2027-02-01');

    const switchedToMonthly = await helpers.updateSubscription({
      id: realigned.id,
      frequency: SUBSCRIPTION_FREQUENCIES.monthly,
      raw: true,
    });
    expect(switchedToMonthly).toMatchObject({ frequency: 'monthly', anchorDay: 15, secondAnchorDay: null });
    // Monthly on the 15th, after the paid Jan 15.
    expect(await helpers.getOpenSubscriptionPeriod({ id: realigned.id })).toMatchObject({
      dueDate: '2027-02-15',
      nominalDueDate: null,
    });

    // Skipping a moved period steps from its nominal date; pay-preview reads a moved period.
    const skipped = await helpers.createSubscription({
      ...paycheck,
      dueDate: '2027-01-31',
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.before,
      raw: true,
    });
    const movedPeriod = await helpers.getOpenSubscriptionPeriod({ id: skipped.id });
    expect(movedPeriod).toMatchObject({ dueDate: '2027-01-29', nominalDueDate: '2027-01-31' });

    const preview = await helpers.getSubscriptionPayPreview({ id: skipped.id, periodId: movedPeriod.id });
    expect(preview.statusCode).toBe(200);

    await helpers.skipSubscriptionPeriod({ id: skipped.id, periodId: movedPeriod.id, raw: true });
    expect(await helpers.getOpenSubscriptionPeriod({ id: skipped.id })).toMatchObject({
      dueDate: '2027-02-15',
      nominalDueDate: null,
    });

    // A valid single-day change keeps the other stored day; the open period follows the skipped Jan 31.
    const oneDayChanged = await helpers.updateSubscription({ id: skipped.id, anchorDay: 10, raw: true });
    expect(oneDayChanged).toMatchObject({ anchorDay: 10, secondAnchorDay: 31 });
    expect((await helpers.getOpenSubscriptionPeriod({ id: skipped.id })).dueDate).toBe('2027-02-10');

    // Estimate only (no due date): the start snaps onto a Saturday payday, moved to Monday.
    const saturday = upcomingSaturday();
    const saturdayDay = Number(saturday.slice(8, 10));
    const expectedNext = plusDays({ date: saturday, days: 2 });
    const estimated = await helpers.createSubscription({
      ...paycheck,
      anchorDay: saturdayDay,
      secondAnchorDay: saturdayDay <= 14 ? saturdayDay + 14 : saturdayDay - 14,
      startDate: plusDays({ date: saturday, days: -1 }),
      weekendShift: SUBSCRIPTION_WEEKEND_SHIFTS.after,
      raw: true,
    });

    const listResponse = await helpers.getSubscriptions();
    expect(listResponse.statusCode).toBe(200);
    const estimatedItem = helpers.extractResponse(listResponse).find((s) => s.id === estimated.id);
    expect(estimatedItem).toMatchObject({ nextDueDate: expectedNext, currentPeriod: null });

    const detailResponse = await helpers.getSubscriptionById({ id: estimated.id });
    expect(detailResponse.statusCode).toBe(200);
    expect(helpers.extractResponse(detailResponse).nextExpectedDate).toBe(expectedNext);

    const upcomingResponse = await helpers.getUpcomingPayments({ limit: 20 });
    expect(upcomingResponse.statusCode).toBe(200);
    const upcoming = helpers.extractResponse(upcomingResponse).find((p) => p.subscriptionId === estimated.id);
    expect(upcoming).toMatchObject({ nextPaymentDate: expectedNext });
  });
});
