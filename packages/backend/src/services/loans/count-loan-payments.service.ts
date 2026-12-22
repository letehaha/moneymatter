import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { connection } from '@models/connection';
import { type FindTransactionsOptions, findTransactions } from '@models/transactions-query';
import { Op, QueryTypes, col, fn, literal } from 'sequelize';

export interface LoanPaymentTotals {
  count: number;
  /** Cash leg amount when the loan owner paid in the loan currency, else the loan leg amount; unrounded. */
  totalPaid: Money;
  /** Loan leg amounts; unrounded. */
  principalPaid: Money;
  /** Stored interest of the payments `totalPaid` counts at the cash amount; unrounded. */
  interestPaid: Money;
  /** Cash minus principal of the payments `totalPaid` counts at the cash amount that have no interest; unrounded. */
  unsplitPaid: Money;
  firstPaymentAt: Date;
  /** Payments in the loan's effective default category: its own, else the owner's. */
  defaultCategoryCount: number;
}

/** Pairs cash leg `c` with loan leg `loanLeg` when the loan owner paid in the loan currency. */
const sameCurrencyCashLegOfSql = ({ loanLeg }: { loanLeg: string }): string => `
  c."transferId" = ${loanLeg}."transferId" AND c.id <> ${loanLeg}.id
    AND c."transferNature" = 'transfer_to_loan' AND c."transactionType" = 'expense'
    AND c."currencyCode" = ${loanLeg}."currencyCode"
    AND c."userId" = ${loanLeg}."userId"`;

/** Cash leg amount of loan leg `"Transactions"` when the loan owner paid in the loan currency, else NULL. */
export const sameCurrencyCashAmountSql = `(
  -- planned-ok: the cash leg shares its loan leg's planned state
  SELECT c."amount" FROM "Transactions" c
  WHERE ${sameCurrencyCashLegOfSql({ loanLeg: '"Transactions"' })} AND c."deletedAt" IS NULL
)`;

const cashLegAmountSql = `COALESCE(${sameCurrencyCashAmountSql}, "Transactions"."amount")`;

const interestPaidSql = `COALESCE((
  -- planned-ok: the cash leg shares its loan leg's planned state
  SELECT "Transactions"."interestAmount" FROM "Transactions" c
  WHERE ${sameCurrencyCashLegOfSql({ loanLeg: '"Transactions"' })} AND c."deletedAt" IS NULL
), 0)`;

const inDefaultCategorySql = `CASE WHEN "Transactions"."categoryId" = (
  SELECT COALESCE(d."defaultCategoryId", c.id) FROM "LoanDetails" d
  JOIN "Users" u ON u.id = d."userId"
  LEFT JOIN "Categories" c ON c.id = u."defaultCategoryId" AND c."userId" = u.id
  WHERE d."accountId" = "Transactions"."accountId"
) THEN 1 END`;

const unsplitPaidSql = `CASE WHEN "Transactions"."interestAmount" IS NULL
  THEN ${cashLegAmountSql} - "Transactions"."amount" ELSE 0 END`;

/** Which legs on a loan account are its payments. */
export const loanPaymentLegsPolicy = ({
  userId,
}: {
  userId: number;
}): Pick<FindTransactionsOptions, 'planned' | 'access' | 'transfers' | 'balanceAdjustments' | 'completeness'> => ({
  planned: 'exclude',
  access: { creator: userId },
  transfers: { natures: [TRANSACTION_TRANSFER_NATURE.transfer_to_loan] },
  // An adjustment-flagged leg still moved the loan balance, so it is a payment.
  balanceAdjustments: 'include',
  completeness: 'all',
});

// One query for every loan instead of a per-loan round trip. Loans with zero
// payments are absent from the result.
export const getLoanPaymentTotalsByAccountIds = async ({
  userId,
  accountIds,
}: {
  userId: number;
  accountIds: string[];
}): Promise<Map<string, LoanPaymentTotals>> => {
  if (accountIds.length === 0) return new Map();

  // Aggregates only, no Money attribute is read through raw.
  const grouped = (await findTransactions({
    ...loanPaymentLegsPolicy({ userId }),
    where: { accountId: { [Op.in]: accountIds } },
    attributes: [
      'accountId',
      [fn('COUNT', col('id')), 'count'],
      [fn('SUM', literal(cashLegAmountSql)), 'totalPaidSum'],
      [fn('SUM', col('amount')), 'principalPaidSum'],
      [fn('SUM', literal(interestPaidSql)), 'interestPaidSum'],
      [fn('SUM', literal(unsplitPaidSql)), 'unsplitPaidSum'],
      [fn('MIN', col('time')), 'firstPaymentAt'],
      [fn('COUNT', literal(inDefaultCategorySql)), 'defaultCategoryCount'],
    ],
    group: ['accountId'],
    raw: true,
  })) as unknown as {
    accountId: string;
    count: string | number;
    totalPaidSum: string;
    principalPaidSum: string;
    interestPaidSum: string;
    unsplitPaidSum: string;
    firstPaymentAt: Date | string;
    defaultCategoryCount: string | number;
  }[];

  return new Map(
    grouped.map((row) => [
      row.accountId,
      {
        count: Number(row.count),
        totalPaid: Money.fromDecimal(row.totalPaidSum),
        principalPaid: Money.fromDecimal(row.principalPaidSum),
        interestPaid: Money.fromDecimal(row.interestPaidSum),
        unsplitPaid: Money.fromDecimal(row.unsplitPaidSum),
        firstPaymentAt: new Date(row.firstPaymentAt),
        defaultCategoryCount: Number(row.defaultCategoryCount),
      },
    ]),
  );
};

/** Loan-owner cash legs of the payments to `loanAccountIds` made in the loan currency, planned and trashed ones included. */
export const sameCurrencyLoanCashLegsSql = ({ loanAccountIds }: { loanAccountIds: string[] }): string => `
  -- planned-ok: callers pick the planned and trashed payments in or out themselves
  FROM "Transactions" c
  JOIN "Transactions" l ON ${sameCurrencyCashLegOfSql({ loanLeg: 'l' })}
  WHERE l."accountId" IN (${loanAccountIds.map((id) => connection.sequelize.escape(id)).join(', ')})
    AND l."transferNature" = 'transfer_to_loan'`;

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
