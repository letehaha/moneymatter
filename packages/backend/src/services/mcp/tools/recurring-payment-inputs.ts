import { SEMI_MONTHLY_MIN_GAP_DAYS } from '@bt/shared/subscriptions/recurrence';
import { MAX_REMIND_BEFORE_PRESETS, REMIND_BEFORE_PRESETS, type RemindBeforePreset } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { createSubscriptionBodyShape, matchingRulesSchema } from '@controllers/subscriptions/shared-schemas';
import { z } from 'zod';

const MATCHING_RULES_DESCRIPTION = [
  'Rules that auto-link imported or new transactions to this recurring payment: { rules: [...] }. { "rules": [] } turns auto-matching off (link by hand). A transaction is linked when EVERY rule passes (AND), the recurring payment is active, its transactionType matches and, if it has an accountId, the account matches. Rules also drive the 12-month historical suggestions. They cannot be combined with autoRecord=true.',
  'Rule shapes:',
  '- { "field": "note", "operator": "contains_any", "value": ["netflix", "nflx"] }: the note contains any keyword (case-insensitive), 1+ non-empty keywords.',
  '- { "field": "amount", "operator": "between", "value": { "min": 9, "max": 11 }, "currencyCode": "USD" }: absolute amount within the decimal bounds, inclusive. Without currencyCode amounts are compared in each transaction currency; with it other currencies are converted first and get 5% tolerance.',
  '- { "field": "transactionType", "operator": "equals", "value": "expense" | "income" }',
  '- { "field": "accountId", "operator": "equals", "value": "<account uuid>" }',
  '- { "field": "payeeId", "operator": "equals", "value": "<payee uuid>" }: the transaction has this payee. Deleting the payee clears all of the recurring payment rules (matching turns off); merging it moves the rule to the target payee.',
].join('\n');

export const recurringPaymentMatchingRulesInput = matchingRulesSchema.optional().describe(MATCHING_RULES_DESCRIPTION);

export const recurringPaymentMatchingRulesUpdateInput = matchingRulesSchema
  .optional()
  .describe(`Replaces ALL matching rules (send the full list; omit to keep them).\n${MATCHING_RULES_DESCRIPTION}`);

const remindBeforePresets = Object.values(REMIND_BEFORE_PRESETS) as [RemindBeforePreset, ...RemindBeforePreset[]];

/** Fields create_recurring_payment and update_recurring_payment share beyond the core schedule: payee, tags, reminders, auto-record. */
export const recurringPaymentExtraInputs = {
  anchorDay: createSubscriptionBodyShape.anchorDay.describe(
    'With frequency="semi_monthly", one payment day of month (1-31, 31 = last day). For other frequencies omit it, or pass 31 with a dueDate on the last day of a month to always pay on the last day',
  ),
  secondAnchorDay: createSubscriptionBodyShape.secondAnchorDay.describe(
    `The other payment day of month (1-31, 31 = last day), at least ${SEMI_MONTHLY_MIN_GAP_DAYS} days from anchorDay. Only for frequency="semi_monthly"; omit for other frequencies`,
  ),
  weekendShift: createSubscriptionBodyShape.weekendShift.describe(
    'Move a due date that falls on a weekend: "before" (Friday) or "after" (Monday). Null turns the move off',
  ),
  payeeId: recordId()
    .nullable()
    .optional()
    .describe(
      'Payee ID (from get_payees) stamped onto matched or booked transactions that have no payee. Null clears it.',
    ),
  tagIds: z
    .array(recordId())
    .optional()
    .describe(
      'Tag IDs (from get_tags) added to matched or booked transactions. On update replaces the whole set; [] clears it.',
    ),
  remindBefore: z
    .array(z.enum(remindBeforePresets))
    .max(MAX_REMIND_BEFORE_PRESETS)
    .optional()
    .describe(
      `Reminder offsets before each due date ("0_days" = on the day), up to ${MAX_REMIND_BEFORE_PRESETS}. Needs a dueDate. On update replaces the list.`,
    ),
  notifyEmail: z.boolean().optional().describe('Also email the reminders (in-app ones are always sent)'),
  autoRecord: z
    .boolean()
    .optional()
    .describe(
      'Book the payment automatically on each due date. Needs a manual (not bank-connected) accountId, expectedAmount + expectedCurrencyCode and a dueDate; matchingRules must be empty.',
    ),
};
