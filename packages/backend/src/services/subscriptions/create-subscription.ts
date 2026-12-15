import { normalizeRecurrence, occurrenceOnOrAfter } from '@bt/shared/subscriptions/recurrence';
import {
  type EntityLogoWritePayload,
  RemindBeforePreset,
  SUBSCRIPTION_FREQUENCIES,
  SUBSCRIPTION_INTERVAL_UNITS,
  SUBSCRIPTION_TYPES,
  SUBSCRIPTION_WEEKEND_SHIFTS,
  TRANSACTION_TYPES,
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

import {
  assertAmountCurrencyConsistent,
  assertAutoRecordAccountIsManual,
  assertAutoRecordConsistent,
  assertRecurrenceConsistent,
  assertSemiMonthlyDaysConsistent,
  validateAccountOwnership,
  validateCategoryOwnership,
  validatePayeeOwnership,
  validateRulePayeesOwnership,
  validateTagsOwnership,
} from './helpers';
import { assertInstallmentScheduleComplete } from './installments';
import { resolveOpenPeriodStatus } from './resolve-period-status';
import { periodDateFields, scheduleRuleOf } from './schedule-rule';

interface CreateSubscriptionParams extends EntityLogoWritePayload {
  userId: number;
  name: string;
  type?: SUBSCRIPTION_TYPES;
  transactionType?: TRANSACTION_TYPES;
  expectedAmount?: number | null;
  expectedCurrencyCode?: string | null;
  frequency: SUBSCRIPTION_FREQUENCIES;
  intervalUnit?: SUBSCRIPTION_INTERVAL_UNITS | null;
  intervalCount?: number | null;
  /** One of the two days of a `semi_monthly` schedule; other frequencies take it from `dueDate`. */
  anchorDay?: number | null;
  secondAnchorDay?: number | null;
  weekendShift?: SUBSCRIPTION_WEEKEND_SHIFTS | null;
  startDate: string;
  endDate?: string | null;
  accountId?: string | null;
  categoryId?: string | null;
  payeeId?: string | null;
  tagIds?: string[];
  matchingRules?: SubscriptionMatchingRules;
  notes?: string | null;
  dueDate?: string | null;
  maxOccurrences?: number | null;
  remindBefore?: RemindBeforePreset[];
  notifyEmail?: boolean;
  autoRecord?: boolean;
}

export const createSubscription = withTransaction(
  async ({
    userId,
    accountId = null,
    categoryId = null,
    payeeId = null,
    tagIds = [],
    matchingRules = { rules: [] },
    expectedAmount = null,
    expectedCurrencyCode = null,
    endDate = null,
    notes = null,
    dueDate = null,
    frequency,
    intervalUnit = null,
    intervalCount = null,
    anchorDay: semiMonthlyAnchorDay = null,
    secondAnchorDay = null,
    weekendShift = null,
    logoDomain,
    logoInitials,
    logoColor,
    logoIcon,
    logoImage,
    ...rest
  }: CreateSubscriptionParams) => {
    await assertCurrencyCodesVisible({
      userId,
      codes: [expectedCurrencyCode, ...matchingRules.rules.map((rule) => rule.currencyCode)],
    });

    if (accountId) {
      await validateAccountOwnership({ accountId, userId });
    }

    if (categoryId) {
      await validateCategoryOwnership({ categoryId, userId });
    }

    if (payeeId) {
      await validatePayeeOwnership({ payeeId, userId });
    }

    await validateRulePayeesOwnership({ rules: matchingRules.rules, userId });

    const uniqueTagIds = [...new Set(tagIds)];
    await validateTagsOwnership({ tagIds: uniqueTagIds, userId });

    // Internal callers skip the request schema, so the recurrence rules are enforced here
    // too. A step equal to a preset is stored as that preset.
    assertRecurrenceConsistent({ frequency, intervalUnit, intervalCount });
    const recurrence = normalizeRecurrence({ frequency, intervalUnit, intervalCount });
    assertSemiMonthlyDaysConsistent({ frequency, anchorDay: semiMonthlyAnchorDay, secondAnchorDay });
    const isSemiMonthly = recurrence.frequency === SUBSCRIPTION_FREQUENCIES.semiMonthly;

    // Enforce the installment invariant here too (not just in the controller) so MCP
    // callers, which reach the service directly, fail cleanly rather than on the DB CHECK.
    assertInstallmentScheduleComplete({
      type: rest.type ?? SUBSCRIPTION_TYPES.subscription,
      maxOccurrences: rest.maxOccurrences,
      dueDate,
    });

    // Amount and currency must travel together (covers MCP callers that bypass the
    // controller's request schema).
    assertAmountCurrencyConsistent({ expectedAmount, expectedCurrencyCode });

    // Auto-record needs booking inputs and is mutually exclusive with matching
    // rules — assert against the resolved post-default values so MCP callers
    // hit the same gate as HTTP callers.
    assertAutoRecordConsistent({
      autoRecord: rest.autoRecord ?? false,
      accountId,
      expectedAmount,
      expectedCurrencyCode,
      matchingRules,
    });
    await assertAutoRecordAccountIsManual({ autoRecord: rest.autoRecord ?? false, accountId, userId });

    // The subscriptions summary converts expectedAmount into the user's base
    // currency, and that conversion requires a UsersCurrencies row for the
    // subscription's currency. Connect it here (idempotent) so a subscription
    // in a never-used currency doesn't fail conversion later. Lives in the
    // service so MCP callers get the same guarantee as HTTP ones.
    if (expectedCurrencyCode) {
      await ensureUserCurrencyConnected({ userId, currencyCode: expectedCurrencyCode });
    }

    // Derive the calendar day from dueDate so recurring logic can anchor
    // future periods to the same day-of-month without reparsing the date.
    // Semi-monthly takes both days from the user, since a clamped dueDate
    // (Nov 30 for "the last day") can't say which day it stands for.
    let anchorDay: number | null = null;
    if (isSemiMonthly) {
      anchorDay = semiMonthlyAnchorDay;
    } else if (dueDate) {
      anchorDay = new Date(dueDate + 'T00:00:00Z').getUTCDate();
    }

    // The API exchanges decimals; the DECIMAL column takes a Money directly.
    // It is stored at the decimals of the currency it is billed in.
    const expectedAmountMoney =
      expectedAmount != null
        ? await roundToCurrency({
            money: Money.fromDecimal(expectedAmount),
            userId,
            currencyCode: expectedCurrencyCode!,
            mode: 'half-up',
          })
        : null;

    const subscription = await Subscriptions.create({
      userId,
      accountId,
      categoryId,
      payeeId,
      matchingRules,
      expectedAmount: expectedAmountMoney,
      expectedCurrencyCode,
      endDate,
      notes,
      dueDate,
      anchorDay,
      secondAnchorDay,
      weekendShift,
      ...recurrence,
      ...rest,
      // A supplied logo value is a manual override (`logoSource: 'manual'` makes
      // the resolver treat it as authoritative); null keys on create change
      // nothing, so they resolve to no writes and the resolver stays in charge.
      ...(await applyManualLogoWrite({ write: { logoDomain, logoInitials, logoColor, logoIcon, logoImage } })),
    });

    if (uniqueTagIds.length > 0) {
      await subscription.$set('tags', uniqueTagIds);
    }

    // When a dueDate is provided, create the first period so the subscription
    // immediately has a trackable payment target. A past dueDate is born overdue
    // (mirrors the cron) instead of showing "in -1 days" until the next cron tick.
    if (dueDate) {
      const first = occurrenceOnOrAfter({ rule: scheduleRuleOf({ subscription }), date: dueDate });
      await SubscriptionPeriods.create({
        subscriptionId: subscription.id,
        ...periodDateFields(first),
        status: resolveOpenPeriodStatus({ dueDate: first.dueDate }),
      });
    }

    // Always enqueue: the resolver no-ops on `logoSource: 'manual'` rows, so a
    // manual logo is never clobbered. Deferred to afterCommit so the worker only
    // sees a committed row.
    enqueueLogoResolutionAfterCommit({ entity: 'subscription', id: subscription.id });

    // Surface expectedAmount as a decimal number so the response matches GET.
    const plain = subscription.toJSON() as Subscriptions;
    return {
      ...plain,
      expectedAmount: moneyToApiDecimalOrNull(plain.expectedAmount),
      tagIds: uniqueTagIds,
    };
  },
);
