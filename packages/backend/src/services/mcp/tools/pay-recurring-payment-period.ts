import { recordId } from '@common/lib/zod/custom-types';
import { markPeriodPaidBodySchema } from '@controllers/subscriptions/shared-schemas';
import { transactionTimeSchema } from '@controllers/transactions.controller/schemas';
import { markPeriodPaid } from '@services/subscriptions/mark-period-paid';

import { defineTool } from '../define-tool';

const bodyShape = markPeriodPaidBodySchema.shape;

export const payRecurringPaymentPeriodTool = defineTool({
  name: 'pay_recurring_payment_period',
  toolset: 'subscriptions',
  access: 'write',
  description:
    'Mark a recurring payment period as paid and open the next one. Either link an existing transaction (transactionId) or book a new one (createTransaction: true, with optional amount, time and accountId); the two cannot be combined. With neither, the period is only marked paid and no transaction is attached. A booked transaction is owned by the period: revert_recurring_payment_period deletes it. Only upcoming or overdue periods can be paid. Check the amounts first with preview_recurring_payment. Returns the period.',
  // The REST body takes `time` as any date string; the tool takes an ISO 8601 one, and the full
  // body schema below still parses it into the Date the service wants.
  input: {
    subscriptionId: recordId().describe('ID of the recurring payment'),
    periodId: recordId().describe('ID of the period to pay (from get_recurring_payment_periods)'),
    transactionId: bodyShape.transactionId.describe(
      'ID of an existing transaction to link as the payment (see preview_recurring_payment). Not together with createTransaction',
    ),
    createTransaction: bodyShape.createTransaction.describe(
      'true to book a new transaction for this payment. Not together with transactionId',
    ),
    amount: bodyShape.amount.describe(
      'Decimal amount of the created transaction, in the account’s currency. Default: the recurring payment’s expected amount. Only with createTransaction',
    ),
    time: transactionTimeSchema()
      .optional()
      .describe('When the payment happened (ISO 8601). Default: now. Only with createTransaction'),
    accountId: bodyShape.accountId.describe(
      'Account to book the created transaction on. It is also saved on the recurring payment, so give it for a recurring payment that has no account yet. Only with createTransaction',
    ),
    notes: bodyShape.notes.describe('Note to keep on the period'),
  },
  validate: ({ args }) => {
    // The either-or rule spans fields, so it runs on the REST body schema, not on the shape.
    const { subscriptionId, periodId, ...rest } = args;
    return { subscriptionId, periodId, body: markPeriodPaidBodySchema.parse(rest) };
  },
  run: ({ userId, args: { subscriptionId, periodId, body } }) =>
    markPeriodPaid({
      userId,
      subscriptionId,
      periodId,
      transactionId: body.transactionId,
      notes: body.notes,
      createTransaction: body.createTransaction,
      amount: body.amount,
      time: body.time,
      accountId: body.accountId,
    }),
});
