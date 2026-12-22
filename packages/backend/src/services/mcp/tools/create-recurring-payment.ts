import {
  createSubscriptionBodySchema,
  createSubscriptionBodyShape as shape,
} from '@controllers/subscriptions/shared-schemas';
import { createSubscription } from '@services/subscriptions';

import { defineTool } from '../define-tool';
import { recurringPaymentExtraInputs, recurringPaymentMatchingRulesInput } from './recurring-payment-inputs';

export const createRecurringPaymentTool = defineTool({
  name: 'create_recurring_payment',
  toolset: 'subscriptions',
  access: 'write',
  description:
    'Create a new recurring payment: a subscription, bill, installment plan or recurring income. Use type="subscription" for SaaS/streaming services, type="bill" for rent, utilities and taxes, and type="installment" for a finite financed purchase paid off over a fixed number of payments. An installment requires maxOccurrences (number of payments) and dueDate (first payment date). For a schedule no preset fits (e.g. every 30 days), use frequency="custom" with intervalUnit and intervalCount. expectedAmount is a decimal in expectedCurrencyCode.',
  input: {
    name: shape.name.describe('Display name of the recurring payment (e.g. "Netflix", "Electricity")'),
    frequency: shape.frequency.describe(
      'Billing frequency: weekly, biweekly, semi_monthly (twice a month, then pass anchorDay and secondAnchorDay), monthly, quarterly, semi_annual, annual, or custom (then pass intervalUnit and intervalCount)',
    ),
    intervalUnit: shape.intervalUnit.describe(
      'Unit of a custom frequency: day, week, month or year. Only with frequency="custom"',
    ),
    intervalCount: shape.intervalCount.describe(
      'Repeat every N units for a custom frequency (day up to 366, week 104, month 120, year 10). Only with frequency="custom"',
    ),
    startDate: shape.startDate.describe('Start date of the recurring payment (ISO 8601, e.g. "2024-01-01")'),
    type: shape.type.describe('Type: "subscription" (default), "bill", or "installment"'),
    transactionType: shape.transactionType.describe('Transaction type: "expense" (default) or "income"'),
    expectedAmount: shape.expectedAmount.describe(
      'Expected payment amount as a decimal (e.g. 9.99). Use with expectedCurrencyCode',
    ),
    expectedCurrencyCode: shape.expectedCurrencyCode.describe('Currency code for expectedAmount (e.g. "USD", "EUR")'),
    endDate: shape.endDate.describe('End date if the recurring payment is finite (ISO 8601)'),
    dueDate: shape.dueDate.describe(
      'First payment date (ISO 8601). Required for installments; enables a payment schedule.',
    ),
    maxOccurrences: shape.maxOccurrences.describe(
      'Total number of payments. Required for installments; null/omitted means an indefinite schedule.',
    ),
    accountId: shape.accountId.describe('Account ID to associate with this recurring payment'),
    categoryId: shape.categoryId.describe('Category ID to associate with this recurring payment'),
    notes: shape.notes.describe('Additional notes about the recurring payment'),
    matchingRules: recurringPaymentMatchingRulesInput,
    ...recurringPaymentExtraInputs,
  },
  // The amount, installment, auto-record and date-order rules span fields, so they run on the REST schema.
  validate: ({ args }) => createSubscriptionBodySchema.parse(args),
  run: async ({ userId, args }) => {
    const result = await createSubscription({ userId, ...args });

    return result;
  },
});
