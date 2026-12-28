import {
  BudgetPlanPaymentScope,
  RecordId,
  SUBSCRIPTION_LINK_STATUS,
  SUBSCRIPTION_PERIOD_STATUSES,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import { Money } from '@common/types/money';
import BudgetPlans from '@models/budget-plans.model';
import { connection } from '@models/connection';
import { excludeFromStatsSql } from '@services/stats/stats-transactions';
import { QueryTypes } from 'sequelize';

import { localMidnight } from './date-ranges';

type PaymentWindow = { plan: BudgetPlans; start: string; end: string; tomorrow: string; timezone: string };

const cutoff = localMidnight({ param: 'tomorrow' });
const RECORDED_PAYMENTS_SCOPE = `
    FROM real_transactions t
    JOIN "BudgetPlanAccounts" pa ON pa."accountId" = t."accountId" AND pa."planId" = :planId
    JOIN "Accounts" a ON a.id = t."accountId" AND a."userId" = :ownerId AND a."excludeFromStats" = false
    WHERE t."userId" = :ownerId
      AND t."time" >= ${localMidnight({ param: 'start' })} AND t."time" < ${localMidnight({ param: 'end' })}
      AND (t."transferNature" = :notTransfer
        OR (t."transferNature" = :loanTransfer AND t."transactionType" = 'expense'))
      AND NOT COALESCE(t."externalData" @> '{"balanceAdjustment": true}'::jsonb, false)
      AND ${excludeFromStatsSql({ alias: 't' })}
      AND (EXISTS (
        SELECT 1 FROM "SubscriptionTransactions" l
        JOIN "Subscriptions" s ON s.id = l."subscriptionId" AND s."userId" = :ownerId
        WHERE l."transactionId" = t.id AND l."status" = :active
      ) OR EXISTS (
        SELECT 1 FROM "SubscriptionPeriods" p
        JOIN "Subscriptions" s ON s.id = p."subscriptionId" AND s."userId" = :ownerId
        WHERE p."transactionId" = t.id AND p."status" = :paid
      ))
`;

const queryOptions = ({ plan, start, end, tomorrow, timezone }: PaymentWindow) => ({
  type: QueryTypes.SELECT,
  replacements: {
    planId: plan.id,
    ownerId: plan.userId,
    active: SUBSCRIPTION_LINK_STATUS.active,
    paid: SUBSCRIPTION_PERIOD_STATUSES.paid,
    notTransfer: TRANSACTION_TRANSFER_NATURE.not_transfer,
    loanTransfer: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
    start,
    end,
    tomorrow,
    timezone,
  },
});

/** Booked payments count by transaction date, including payments on completed schedules. */
export const getRecordedRecurringPayments = async ({
  plan,
  start,
  end,
  tomorrow,
  timezone,
  decimals,
}: PaymentWindow & { decimals: number }) => {
  const [row]: Record<BudgetPlanPaymentScope, string>[] = await connection.sequelize.query(
    `
    SELECT
      COALESCE(SUM(t."refAmount") FILTER (WHERE t."transactionType" = 'income' AND t."time" < ${cutoff}), 0) AS "received",
      COALESCE(SUM(t."refAmount") FILTER (WHERE t."transactionType" = 'expense' AND t."time" < ${cutoff}), 0) AS "paid",
      COALESCE(SUM(t."refAmount") FILTER (WHERE t."transactionType" = 'income' AND t."time" >= ${cutoff}), 0) AS "incoming",
      COALESCE(SUM(t."refAmount") FILTER (WHERE t."transactionType" = 'expense' AND t."time" >= ${cutoff}), 0) AS "outgoing"
${RECORDED_PAYMENTS_SCOPE}
    `,
    queryOptions({ plan, start, end, tomorrow, timezone }),
  );
  const minor = (value: string) => Money.fromDecimal(value).toMinorUnits({ decimals });
  return {
    received: minor(row!.received),
    paid: minor(row!.paid),
    incoming: minor(row!.incoming),
    outgoing: minor(row!.outgoing),
  };
};

export const listRecordedRecurringPayments = async ({
  scope,
  ...window
}: PaymentWindow & { scope: BudgetPlanPaymentScope }): Promise<{ id: RecordId; date: string; amount: string }[]> => {
  const upcoming = scope === 'incoming' || scope === 'outgoing';
  const type = scope === 'received' || scope === 'incoming' ? TRANSACTION_TYPES.income : TRANSACTION_TYPES.expense;
  const options = queryOptions(window);
  return connection.sequelize.query(
    `
    SELECT t.id, (t."time" AT TIME ZONE :timezone)::date::text AS "date", COALESCE(t."refAmount", 0) AS "amount"
    ${RECORDED_PAYMENTS_SCOPE}
      AND t."transactionType" = :type AND t."time" ${upcoming ? '>=' : '<'} ${cutoff}
    `,
    { ...options, replacements: { ...options.replacements, type } },
  );
};
