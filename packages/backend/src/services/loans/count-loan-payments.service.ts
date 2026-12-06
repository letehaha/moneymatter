import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { connection } from '@models/connection';
import { countTransactions, findTransactions } from '@models/transactions-query';
import { Op, QueryTypes, col, fn } from 'sequelize';

// Mirrors the predicate `delete-loan.service` uses to block deletion, so the
// frontend can warn before the user confirms instead of after rejection.
export const countLoanPayments = ({ userId, accountId }: { userId: number; accountId: string }): Promise<number> =>
  countTransactions({
    planned: 'exclude',
    access: { creator: userId },
    transfers: { natures: [TRANSACTION_TRANSFER_NATURE.transfer_to_loan] },
    // An adjustment-flagged leg still moved the loan balance, so it is a payment.
    balanceAdjustments: 'include',
    where: { accountId },
  });

// One query for every loan instead of a per-loan round trip. Loans with zero
// payments are absent from the result; callers default a missing key to 0.
export const countLoanPaymentsByAccountIds = async ({
  userId,
  accountIds,
}: {
  userId: number;
  accountIds: string[];
}): Promise<Map<string, number>> => {
  if (accountIds.length === 0) return new Map();

  const grouped = (await findTransactions({
    planned: 'exclude',
    access: { creator: userId },
    transfers: { natures: [TRANSACTION_TRANSFER_NATURE.transfer_to_loan] },
    balanceAdjustments: 'include',
    completeness: 'all',
    where: { accountId: { [Op.in]: accountIds } },
    attributes: ['accountId', [fn('COUNT', col('id')), 'count']],
    group: ['accountId'],
    raw: true,
  })) as unknown as { accountId: string; count: string | number }[];

  return new Map(grouped.map((row) => [row.accountId, Number(row.count)]));
};

/** Loan-owner cash legs of the payments to `loanAccountIds` made in the loan currency, planned and trashed ones included. */
export const sameCurrencyLoanCashLegsSql = ({ loanAccountIds }: { loanAccountIds: string[] }): string => `
  -- planned-ok: callers pick the planned and trashed payments in or out themselves
  FROM "Transactions" c
  JOIN "Transactions" l ON l."transferId" = c."transferId" AND l.id <> c.id
  WHERE l."accountId" IN (${loanAccountIds.map((id) => connection.sequelize.escape(id)).join(', ')})
    AND l."transferNature" = 'transfer_to_loan'
    AND c."transferNature" = 'transfer_to_loan' AND c."transactionType" = 'expense'
    AND c."currencyCode" = l."currencyCode"
    AND c."userId" = l."userId"`;

// Counted like `paymentsCount`: planned and trashed payments are left out.
export const countSameCurrencyLoanPaymentsByAccountIds = async ({
  accountIds,
}: {
  accountIds: string[];
}): Promise<Map<string, number>> => {
  if (accountIds.length === 0) return new Map();

  const rows: { accountId: string; count: string }[] = await connection.sequelize.query(
    `SELECT l."accountId", COUNT(*) AS count ${sameCurrencyLoanCashLegsSql({ loanAccountIds: accountIds })}
       AND c."isPlanned" = false AND c."deletedAt" IS NULL AND l."deletedAt" IS NULL
     GROUP BY l."accountId"`,
    { type: QueryTypes.SELECT },
  );

  return new Map(rows.map((row) => [row.accountId, Number(row.count)]));
};
