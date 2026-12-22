import {
  type ScheduledDate,
  type ScheduleRule,
  nextOpenOccurrence,
  normalizeRecurrence,
  occurrenceOnOrAfter,
} from '@bt/shared/subscriptions/recurrence';
import {
  type EntityLogoWritePayload,
  type ManualLogoWrite,
  RemindBeforePreset,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_TYPES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  SubscriptionMatchingRules,
} from '@bt/shared/types';
import { roundToCurrency } from '@common/lib/currency-precision';
import { Money, moneyToApiDecimalOrNull } from '@common/types/money';
import SubscriptionPeriods from '@models/subscription-periods.model';
import Subscriptions from '@models/subscriptions.model';
import { applyManualLogoWrite, enqueueLogoResolutionAfterCommit } from '@services/brand-logos';
import { withTransaction } from '@services/common/with-transaction';
import { assertCurrencyCodesVisible } from '@services/currencies/assert-currency-codes-visible';
import { ensureUserCurrencyConnected } from '@services/sharing/auth/ensure-currency-connected.service';
import { Op } from 'sequelize';

import { OPEN_STATUSES, ensureNextPeriodExists, reconcileInstallmentCompletion } from './ensure-next-period';
import {
  assertAmountCurrencyConsistent,
  assertAutoRecordAccountIsManual,
  assertAutoRecordConsistent,
  assertRecurrenceConsistent,
  assertSemiMonthlyDaysConsistent,
  findSubscriptionOrThrow,
  resolveAnchorDay,
  validateAccountOwnership,
  validateCategoryOwnership,
  validatePayeeOwnership,
  validateRulePayeesOwnership,
  validateTagsOwnership,
} from './helpers';
import { assertInstallmentScheduleComplete, assertMaxOccurrencesNotBelowConsumed } from './installments';
import { rescheduleOpenPeriod } from './reschedule-open-period';
import { resolveOpenPeriodStatus } from './resolve-period-status';
import { periodDateFields, periodNominalDate, scheduleRuleOf } from './schedule-rule';
import { getSubscriptionTagIds } from './subscription-tags';

interface UpdateSubscriptionParams extends EntityLogoWritePayload {
  id: string;
  userId: number;
  name?: string;
  type?: SUBSCRIPTION_TYPES;
  expectedAmount?: number | null;
  expectedCurrencyCode?: string | null;
  frequency?: SUBSCRIPTION_FREQUENCIES;
  intervalUnit?: SUBSCRIPTION_INTERVAL_UNITS | null;
  intervalCount?: number | null;
  /** One of the two days of a `semi_monthly` schedule. For the others `dueDate` gives it; 31 means the last day. */
  anchorDay?: number | null;
  secondAnchorDay?: number | null;
  weekendShift?: SUBSCRIPTION_WEEKEND_SHIFTS | null;
  startDate?: string;
  endDate?: string | null;
  accountId?: string | null;
  categoryId?: string | null;
  payeeId?: string | null;
  /** Full replacement of the subscription's tag set. Omitted key leaves it untouched. */
  tagIds?: string[];
  matchingRules?: SubscriptionMatchingRules;
  isActive?: boolean;
  notes?: string | null;
  dueDate?: string | null;
  maxOccurrences?: number | null;
  remindBefore?: RemindBeforePreset[];
  notifyEmail?: boolean;
  autoRecord?: boolean;
}

/**
 * Moves the open period onto the date the current schedule gives it. With
 * `recomputeNominal` (the days changed) it is worked out again from the settled history;
 * otherwise only the weekend move changed, so it keeps its own nominal date.
 */
const realignOpenPeriod = async ({
  subscription,
  rule,
  openPeriod,
  recomputeNominal,
}: {
  subscription: Subscriptions;
  rule: ScheduleRule;
  openPeriod: SubscriptionPeriods;
  recomputeNominal: boolean;
}) => {
  let occurrence: ScheduledDate;
  if (!recomputeNominal) {
    occurrence = occurrenceOnOrAfter({ rule, date: periodNominalDate({ period: openPeriod }) });
  } else {
    const lastConsumed = await SubscriptionPeriods.findOne({
      where: { subscriptionId: subscription.id, status: { [Op.notIn]: OPEN_STATUSES } },
      order: [['dueDate', 'DESC']],
    });
    occurrence = nextOpenOccurrence({
      rule,
      dueDate: subscription.dueDate!,
      settled: lastConsumed && {
        nominal: periodNominalDate({ period: lastConsumed }),
        dueDate: lastConsumed.dueDate,
      },
    });
  }

  await rescheduleOpenPeriod({ subscription, period: openPeriod, occurrence });
};

export const updateSubscription = withTransaction(
  async ({ id, userId, tagIds, ...fields }: UpdateSubscriptionParams) => {
    const subscription = await findSubscriptionOrThrow({ id, userId });

    await assertCurrencyCodesVisible({
      userId,
      codes: [fields.expectedCurrencyCode, ...(fields.matchingRules?.rules.map((rule) => rule.currencyCode) ?? [])],
      allowedWithoutPlan: [
        subscription.expectedCurrencyCode,
        ...subscription.matchingRules.rules.map((rule) => rule.currencyCode),
      ],
    });

    if (fields.accountId !== undefined && fields.accountId !== null) {
      await validateAccountOwnership({ accountId: fields.accountId, userId });
    }

    if (fields.categoryId !== undefined && fields.categoryId !== null) {
      await validateCategoryOwnership({ categoryId: fields.categoryId, userId });
    }

    if (fields.payeeId !== undefined && fields.payeeId !== null) {
      await validatePayeeOwnership({ payeeId: fields.payeeId, userId });
    }

    if (fields.matchingRules) {
      await validateRulePayeesOwnership({ rules: fields.matchingRules.rules, userId });
    }

    const uniqueTagIds = tagIds !== undefined ? [...new Set(tagIds)] : undefined;
    if (uniqueTagIds !== undefined) {
      await validateTagsOwnership({ tagIds: uniqueTagIds, userId });
    }

    // Validate the merged post-update state (incoming field when sent, else the stored
    // value) so switching to — or keeping — an installment without a count + schedule
    // fails cleanly. Covers MCP callers, which bypass the controller's request schema.
    assertInstallmentScheduleComplete({
      type: fields.type ?? subscription.type,
      maxOccurrences: fields.maxOccurrences !== undefined ? fields.maxOccurrences : subscription.maxOccurrences,
      dueDate: fields.dueDate !== undefined ? fields.dueDate : subscription.dueDate,
    });

    // Validate the merged amount/currency pairing (only null-ness matters, so the
    // stored Money vs. the incoming decimal is irrelevant). Covers MCP callers that
    // send a partial payload the controller's request schema can't reconcile.
    assertAmountCurrencyConsistent({
      expectedAmount: fields.expectedAmount !== undefined ? fields.expectedAmount : subscription.expectedAmount,
      expectedCurrencyCode:
        fields.expectedCurrencyCode !== undefined ? fields.expectedCurrencyCode : subscription.expectedCurrencyCode,
    });

    // Auto-record requires the booking inputs and excludes matching rules. Apply
    // against the merged post-update state so a PATCH that only flips the toggle
    // still validates against the eventually-stored account/amount/rules.
    assertAutoRecordConsistent({
      autoRecord: fields.autoRecord !== undefined ? fields.autoRecord : subscription.autoRecord,
      accountId: fields.accountId !== undefined ? fields.accountId : subscription.accountId,
      expectedAmount: fields.expectedAmount !== undefined ? fields.expectedAmount : subscription.expectedAmount,
      expectedCurrencyCode:
        fields.expectedCurrencyCode !== undefined ? fields.expectedCurrencyCode : subscription.expectedCurrencyCode,
      matchingRules: fields.matchingRules !== undefined ? fields.matchingRules : subscription.matchingRules,
    });
    await assertAutoRecordAccountIsManual({
      autoRecord: fields.autoRecord !== undefined ? fields.autoRecord : subscription.autoRecord,
      accountId: fields.accountId !== undefined ? fields.accountId : subscription.accountId,
      userId,
    });

    // A partial payload can only be checked against the stored schedule, so the merged
    // recurrence is validated and normalized here. A step key the payload omits keeps the
    // stored value only while the subscription stays `custom`.
    if (fields.frequency !== undefined || fields.intervalUnit !== undefined || fields.intervalCount !== undefined) {
      const frequency = fields.frequency ?? subscription.frequency;
      const keepsStoredStep =
        frequency === SUBSCRIPTION_FREQUENCIES.custom && subscription.frequency === SUBSCRIPTION_FREQUENCIES.custom;
      const merged = {
        frequency,
        intervalUnit:
          fields.intervalUnit !== undefined ? fields.intervalUnit : keepsStoredStep ? subscription.intervalUnit : null,
        intervalCount:
          fields.intervalCount !== undefined
            ? fields.intervalCount
            : keepsStoredStep
              ? subscription.intervalCount
              : null,
      };
      assertRecurrenceConsistent(merged);
      fields = { ...fields, ...normalizeRecurrence(merged) };
    }

    // Refuse lowering the payment count below the periods already paid/skipped —
    // that history is immutable, so the plan can't shrink beneath it.
    await assertMaxOccurrencesNotBelowConsumed({
      subscriptionId: id,
      maxOccurrences: fields.maxOccurrences !== undefined ? fields.maxOccurrences : subscription.maxOccurrences,
    });

    // The summary endpoint converts expectedAmount into the user's base currency,
    // which requires a UsersCurrencies row for the subscription's currency —
    // connect it (idempotent) whenever the currency is set or changed. Lives in
    // the service so MCP callers get the same guarantee as HTTP ones.
    if (fields.expectedCurrencyCode) {
      await ensureUserCurrencyConnected({ userId, currencyCode: fields.expectedCurrencyCode });
    }

    // Semi-monthly keeps the two days the user chose; a day the payload omits keeps the
    // stored one while the subscription stays semi-monthly. For the others, an omitted
    // anchorDay must survive an unrelated edit, or "last day" (31 on Feb 28) becomes the 28th.
    const mergedFrequency = fields.frequency ?? subscription.frequency;
    const wasSemiMonthly = subscription.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly;
    const anchorDayRequested = fields.anchorDay !== undefined;
    if (mergedFrequency === SUBSCRIPTION_FREQUENCIES.semiMonthly) {
      const storedDays = wasSemiMonthly
        ? { anchorDay: subscription.anchorDay, secondAnchorDay: subscription.secondAnchorDay }
        : { anchorDay: null, secondAnchorDay: null };
      const days = {
        anchorDay: fields.anchorDay !== undefined ? fields.anchorDay : storedDays.anchorDay,
        secondAnchorDay: fields.secondAnchorDay !== undefined ? fields.secondAnchorDay : storedDays.secondAnchorDay,
      };
      assertSemiMonthlyDaysConsistent({ frequency: mergedFrequency, ...days });
      fields = { ...fields, ...days };
    } else {
      assertSemiMonthlyDaysConsistent({
        frequency: mergedFrequency,
        anchorDay: fields.anchorDay,
        secondAnchorDay: fields.secondAnchorDay,
      });
      const mergedDueDate = fields.dueDate !== undefined ? fields.dueDate : subscription.dueDate;
      const keepsStoredAnchor =
        !anchorDayRequested &&
        !wasSemiMonthly &&
        subscription.anchorDay != null &&
        mergedDueDate === subscription.dueDate;
      fields = {
        ...fields,
        anchorDay: keepsStoredAnchor
          ? subscription.anchorDay
          : resolveAnchorDay({ dueDate: mergedDueDate, requested: fields.anchorDay }),
        secondAnchorDay: null,
      };
    }

    // A logo key that changes a stored value → manual override: the resolved patch
    // stamps logoSource and clears whichever of domain/initials the payload
    // replaced, so the background resolver never overwrites the choice. A payload
    // that just re-states the stored values resolves to no writes, keeping the
    // resolver's ownership. Raw logo keys are stripped so only the resolved patch
    // reaches `subscription.update`.
    const { logoDomain, logoInitials, logoColor, logoIcon, logoImage, ...nonLogoFields } = fields;
    fields = {
      ...nonLogoFields,
      ...(await applyManualLogoWrite({
        write: { logoDomain, logoInitials, logoColor, logoIcon, logoImage },
        stored: subscription,
      })),
    } as typeof fields & ManualLogoWrite;

    // Remember the pre-edit type and dueDate before `update` overwrites them. The
    // type lets a change away from installment be detected below; the dueDate lets
    // us tell a genuine reschedule from the edit form re-sending the unchanged
    // (stored) anchor.
    const wasInstallment = subscription.type === SUBSCRIPTION_TYPES.installment;
    const previousDueDate = subscription.dueDate;
    const previousDays = { anchorDay: subscription.anchorDay, secondAnchorDay: subscription.secondAnchorDay };
    const previousWeekendShift = subscription.weekendShift;

    // The amount is stored at its currency's decimals, so a currency change re-rounds the stored
    // amount too. An omitted amount on an unchanged currency stays untouched.
    const { expectedAmount: expectedAmountInput, ...restFields } = fields;
    const expectedCurrencyCode = fields.expectedCurrencyCode ?? subscription.expectedCurrencyCode;
    const currencyChanged =
      fields.expectedCurrencyCode != null && fields.expectedCurrencyCode !== subscription.expectedCurrencyCode;
    let nextAmount: Money | null | undefined;
    if (expectedAmountInput !== undefined) {
      nextAmount = expectedAmountInput === null ? null : Money.fromDecimal(expectedAmountInput);
    } else if (currencyChanged) {
      nextAmount = subscription.expectedAmount;
    }
    if (nextAmount) {
      // `assertAmountCurrencyConsistent` above already rejects an amount without a currency.
      nextAmount = await roundToCurrency({
        money: nextAmount,
        userId,
        currencyCode: expectedCurrencyCode!,
        mode: 'half-up',
      });
    }
    // An automatic logo follows the payee, so a payee change re-resolves it.
    const resetAutoLogo =
      fields.payeeId !== undefined &&
      fields.payeeId !== subscription.payeeId &&
      subscription.logoSource === 'auto' &&
      !('logoSource' in restFields);
    await subscription.update({
      ...restFields,
      ...(nextAmount !== undefined && { expectedAmount: nextAmount }),
      ...(resetAutoLogo && { logoDomain: null, logoSource: null }),
    });
    if (resetAutoLogo) enqueueLogoResolutionAfterCommit({ entity: 'subscription', id });

    // Keep the live schedule in step with an edited due date. Realigning only fires
    // when the due date ACTUALLY changed (`fields.dueDate !== previousDueDate`). The
    // edit form always re-sends the stored dueDate, even on edits that don't touch
    // the schedule (e.g. linking an account). subscriptions.dueDate is the static
    // anchor — it never advances as periods are paid — so once the schedule has
    // moved on, the open period sits ahead of the anchor. Comparing the re-sent
    // anchor against the open period (rather than the pre-edit anchor) would read it
    // as a reschedule and drag the open period backwards onto an already-consumed
    // date, spawning a duplicate overdue period.
    //  - dueDate changed: shift the single open (upcoming/overdue) period onto the
    //    new date and re-resolve its status, so the shown/reminded date and the
    //    next-cycle anchor track the schedule the user just set. Paid/skipped periods
    //    are immutable history and are never moved.
    //  - no open period yet (first time a schedule is added): seed one. Guarding on a
    //    zero TOTAL count stops a re-anchored finished installment (whose only periods
    //    are paid) from duplicating history. A past dueDate is born overdue (mirrors
    //    the cron).
    //  - dueDate cleared to null: the subscription becomes detection-only, so drop any
    //    open period (nothing left to fall due).
    //  - payment days or the weekend move changed: the open period moves to the date
    //    the new schedule gives it, replacing a move by hand.
    const rule = scheduleRuleOf({ subscription });
    const isSemiMonthly = subscription.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly;
    const daysChanged =
      (isSemiMonthly || wasSemiMonthly || anchorDayRequested) &&
      (subscription.anchorDay !== previousDays.anchorDay ||
        subscription.secondAnchorDay !== previousDays.secondAnchorDay);
    const weekendShiftChanged = subscription.weekendShift !== previousWeekendShift;

    const rescheduled = fields.dueDate != null && fields.dueDate !== previousDueDate;
    const realigned = !rescheduled && subscription.dueDate != null && (daysChanged || weekendShiftChanged);
    const openPeriod =
      rescheduled || realigned
        ? await SubscriptionPeriods.findOne({
            where: { subscriptionId: id, status: { [Op.in]: OPEN_STATUSES } },
            order: [['dueDate', 'ASC']],
          })
        : null;

    if (rescheduled) {
      const occurrence = occurrenceOnOrAfter({ rule, date: fields.dueDate! });

      if (openPeriod) {
        await rescheduleOpenPeriod({ subscription, period: openPeriod, occurrence });
      } else {
        const existingPeriodCount = await SubscriptionPeriods.count({ where: { subscriptionId: id } });

        if (existingPeriodCount === 0) {
          await SubscriptionPeriods.create({
            subscriptionId: id,
            ...periodDateFields(occurrence),
            status: resolveOpenPeriodStatus({ dueDate: occurrence.dueDate }),
          });
        }
      }
    } else if (realigned) {
      if (openPeriod) await realignOpenPeriod({ subscription, rule, openPeriod, recomputeNominal: daysChanged });
    } else if (fields.dueDate === null) {
      await SubscriptionPeriods.destroy({
        where: { subscriptionId: id, status: { [Op.in]: OPEN_STATUSES } },
      });
    }

    // Re-evaluate completion/scheduling now that the fields and the open period are
    // up to date.
    if (subscription.type === SUBSCRIPTION_TYPES.installment) {
      // Raising the cap reopens a finished plan and continues the schedule; lowering
      // it to/below the consumed count finalizes the plan and prunes any surplus open
      // period. Both directions handled here.
      await reconcileInstallmentCompletion({ subscription });
    } else if (wasInstallment) {
      // Converting away from installment: the finite-plan cap and completion no longer
      // apply. Drop maxOccurrences so the recurring schedule generates indefinitely.
      // A set `completedAt` means the installment had finished — which forced
      // isActive=false — so reactivate it (a subscription/bill has no "finished" state),
      // then ensure an open period exists to fall due.
      const wasFinished = subscription.completedAt != null;
      await subscription.update({
        maxOccurrences: null,
        ...(wasFinished ? { completedAt: null, isActive: true } : {}),
      });
      // Only continue the schedule if one still exists — a same-edit dueDate clear
      // makes it detection-only.
      if (subscription.dueDate != null) {
        await ensureNextPeriodExists({ subscription });
      }
    }

    // Already-linked transactions keep the tags they were stamped with, the new
    // set applies to later matches only.
    if (uniqueTagIds !== undefined) {
      await subscription.$set('tags', uniqueTagIds);
    }

    // Surface expectedAmount as a decimal number so the response matches GET.
    const plain = subscription.toJSON() as Subscriptions;
    return {
      ...plain,
      expectedAmount: moneyToApiDecimalOrNull(plain.expectedAmount),
      tagIds: uniqueTagIds ?? (await getSubscriptionTagIds({ subscriptionId: id })),
    };
  },
);
