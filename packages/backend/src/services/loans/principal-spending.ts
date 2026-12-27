import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { getReportBaseCurrencyDecimals } from '@common/lib/currency-precision';
import { Money } from '@common/types/money';
import { connection } from '@models/connection';
import { QueryTypes } from 'sequelize';

const assertDecimals = ({ decimals }: { decimals: number }) => {
  if (!Number.isInteger(decimals) || decimals < 0) throw new Error(`Invalid currency decimals: ${decimals}`);
};

const sameCurrencyLoanLegSql = ({ alias, select }: { alias: string; select: string }): string => `(
    -- planned-ok: the loan leg shares its cash leg's planned state
    SELECT ${select}
    FROM "Transactions" l
    WHERE ${alias}."transferNature" = 'transfer_to_loan' AND ${alias}."transactionType" = 'expense'
      AND l."transferId" = ${alias}."transferId" AND l.id <> ${alias}.id
      AND l."currencyCode" = ${alias}."currencyCode" AND l."deletedAt" IS NULL
  )`;

/**
 * The part of a loan payment's cash leg above its principal, in the base currency rounded to
 * `decimals`: refAmount × (cash amount − loan leg amount) / cash amount. NULL unless the row is the
 * cash leg of a loan payment in the loan's own currency, the only pair with a known principal.
 */
const loanPaymentNonPrincipalSql = ({ alias, decimals }: { alias: string; decimals: number }): string => {
  assertDecimals({ decimals });
  return sameCurrencyLoanLegSql({
    alias,
    select: `GREATEST(ROUND(${alias}."refAmount" * (${alias}."amount" - l."amount") / NULLIF(${alias}."amount", 0), ${decimals}), 0)`,
  });
};

/** A row's refAmount as spending: a payment with `countPrincipalAsSpending` false keeps only its non-principal part. */
export const spendingRefAmountSql = ({ alias, decimals }: { alias: string; decimals: number }): string =>
  `(CASE WHEN ${alias}."countPrincipalAsSpending" THEN ${alias}."refAmount"
    ELSE COALESCE(${loanPaymentNonPrincipalSql({ alias, decimals })}, ${alias}."refAmount") END)`;

/**
 * Non-principal part of each loan-payment cash leg among `ids`, keyed by id: `refAmount` in the
 * base currency, `amount` in the payment's own currency. `principal-excluded`
 * keeps only the payments with `countPrincipalAsSpending` false; `all` ignores the flag.
 */
export const getLoanPaymentNonPrincipalParts = async ({
  ids,
  decimals,
  scope,
}: {
  ids: string[];
  /** Decimals of the base currency. */
  decimals: number;
  scope: 'principal-excluded' | 'all';
}): Promise<Map<string, { refAmount: Money; amount: Money }>> => {
  if (ids.length === 0) return new Map();

  const rows: { id: string; refAmount: string; amount: string }[] = await connection.sequelize.query(
    `-- planned-ok: keyed by ids the caller already scoped, planned rows included when it chose them
     SELECT x.id, x."refAmount", x."amount" FROM (
       SELECT t.id, ${loanPaymentNonPrincipalSql({ alias: 't', decimals })} AS "refAmount",
         ${sameCurrencyLoanLegSql({ alias: 't', select: 'GREATEST(t."amount" - l."amount", 0)' })} AS "amount"
       FROM "Transactions" t
       WHERE t.id IN (:ids) AND t."transferNature" = 'transfer_to_loan' AND t."transactionType" = 'expense'
         ${scope === 'principal-excluded' ? 'AND t."countPrincipalAsSpending" = false' : ''}
     ) x
     WHERE x."refAmount" IS NOT NULL`,
    { type: QueryTypes.SELECT, replacements: { ids } },
  );

  return new Map(
    rows.map((row) => [row.id, { refAmount: Money.fromDecimal(row.refAmount), amount: Money.fromDecimal(row.amount) }]),
  );
};

/** Columns `applyLoanPrincipalSpending` inspects to skip non-qualifying rows before querying the DB. */
export const LOAN_PRINCIPAL_FILTER_ATTRIBUTES = [
  'transferNature',
  'transactionType',
  'countPrincipalAsSpending',
] as const;

/**
 * Rewrites the refAmount (and the amount, when selected) of each payment that leaves its principal
 * out of spending to the part that stays, and drops the rows with nothing left.
 */
export const applyLoanPrincipalSpending = async <
  T extends {
    id: string;
    refAmount: Money;
    amount?: Money | null;
    transferNature?: TRANSACTION_TRANSFER_NATURE;
    transactionType?: TRANSACTION_TYPES;
    countPrincipalAsSpending?: boolean;
  },
>({
  rows,
  decimals,
}: {
  rows: T[];
  /** Decimals of the base currency. */
  decimals: number;
}): Promise<T[]> => {
  const candidateIds: string[] = [];
  for (const row of rows) {
    if (row.transferNature !== undefined && row.transferNature !== TRANSACTION_TRANSFER_NATURE.transfer_to_loan) {
      continue;
    }
    if (row.transactionType !== undefined && row.transactionType !== TRANSACTION_TYPES.expense) continue;
    if (row.countPrincipalAsSpending === true) continue;
    candidateIds.push(row.id);
  }
  if (candidateIds.length === 0) return rows;

  const parts = await getLoanPaymentNonPrincipalParts({
    ids: candidateIds,
    decimals,
    scope: 'principal-excluded',
  });
  if (parts.size === 0) return rows;

  return rows.filter((row) => {
    const part = parts.get(row.id);
    if (part === undefined) return true;
    row.refAmount = part.refAmount;
    if (row.amount != null) row.amount = part.amount;
    return !part.refAmount.isZero();
  });
};

/** Sets `spending`, the non-principal part, on the payments that leave their principal out of spending. */
export const attachLoanSpending = async <T extends { id: string; countPrincipalAsSpending: boolean }>({
  transactions,
  userId,
}: {
  transactions: T[];
  userId: number;
}): Promise<void> => {
  const ids = transactions.filter((tx) => !tx.countPrincipalAsSpending).map((tx) => tx.id);
  if (!ids.length) return;
  const parts = await getLoanPaymentNonPrincipalParts({
    ids,
    decimals: await getReportBaseCurrencyDecimals({ userId }),
    scope: 'principal-excluded',
  });
  for (const tx of transactions) {
    const spending = parts.get(tx.id);
    if (spending) Object.assign(tx, { spending });
  }
};
