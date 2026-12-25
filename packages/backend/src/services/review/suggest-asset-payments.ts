import {
  ACCOUNT_STATUSES,
  type RecordId,
  REVIEW_ITEM_TYPE,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import { connection } from '@models/connection';
import LoanDetails from '@models/loan-details.model';
import type Transactions from '@models/transactions.model';
import { extractRawFromTransaction } from '@services/payees/extraction.service';
import { normalizePayeeName } from '@services/payees/normalize-name';
import { QueryTypes } from 'sequelize';

import { type LoanCandidate, pickLoan } from './pick-loan';

const loadLoans = async ({ userId }: { userId: number }): Promise<LoanCandidate[]> => {
  const loans = await LoanDetails.findAll({
    where: { userId },
    include: [{ model: Accounts, as: 'account', where: { status: ACCOUNT_STATUSES.active }, required: true }],
  });
  const owed = loans.filter((loan) => loan.account.currentBalance.isNegative());
  if (!owed.length) return [];

  const paidPayees: { accountId: string; payeeId: string }[] = await connection.sequelize.query(
    `SELECT DISTINCT loan."accountId", cash."payeeId"
       FROM real_transactions loan
       JOIN real_transactions cash ON cash."transferId" = loan."transferId" AND cash.id <> loan.id
      WHERE loan."accountId" IN (:accountIds)
        AND loan."transferNature" = :nature
        AND cash."payeeId" IS NOT NULL`,
    {
      type: QueryTypes.SELECT,
      replacements: {
        accountIds: owed.map((loan) => loan.accountId),
        nature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
      },
    },
  );

  return owed.map((loan) => ({
    accountId: loan.accountId,
    currencyCode: loan.account.currencyCode,
    expectedPayment: [loan.plannedPayment, loan.minPayment].find((payment) => payment?.isPositive()) ?? null,
    paymentDayOfMonth: loan.paymentDayOfMonth,
    lenderName: normalizePayeeName({ raw: loan.lenderName ?? '' }),
    payeeIds: new Set(paidPayees.filter((row) => row.accountId === loan.accountId).map((row) => row.payeeId)),
  }));
};

/**
 * The asset or vehicle each payee's latest earlier transaction was linked to; a payee last left
 * unlinked is absent. An unlinked row whose suggestion still waits for an answer says nothing either way.
 */
const loadLastLinkedAssets = async ({ userId, transactions }: { userId: number; transactions: Transactions[] }) => {
  const payeeIds = [...new Set(transactions.flatMap((tx) => tx.payeeId ?? []))];
  if (!payeeIds.length) return new Map<string, RecordId>();

  const rows: { payeeId: string; linkedAssetId: RecordId | null }[] = await connection.sequelize.query(
    `SELECT DISTINCT ON (t."payeeId") t."payeeId", t."linkedAssetId"
       FROM real_transactions t
       JOIN "Accounts" a ON a.id = t."accountId" AND a."userId" = :userId
      WHERE t."payeeId" IN (:payeeIds)
        AND t.id NOT IN (:transactionIds)
        AND t."transferNature" = :nature
        AND t."paymentParentId" IS NULL
        AND (t."linkedAssetId" IS NOT NULL OR NOT EXISTS (
          SELECT 1 FROM "ReviewItems" ri
          WHERE ri."transactionId" = t.id AND ri."userId" = :userId AND ri.type = :pendingType
        ))
      ORDER BY t."payeeId", t.time DESC, t."createdAt" DESC`,
    {
      type: QueryTypes.SELECT,
      replacements: {
        userId,
        payeeIds,
        transactionIds: transactions.map((tx) => tx.id),
        pendingType: REVIEW_ITEM_TYPE.assetPayment,
        nature: TRANSACTION_TRANSFER_NATURE.not_transfer,
      },
    },
  );

  return new Map(rows.flatMap((row) => (row.linkedAssetId ? [[row.payeeId, row.linkedAssetId] as const] : [])));
};

/** Loan, vehicle or asset account per transaction id, for the rows that look like a payment for one. */
export const suggestAssetPayments = async ({
  userId,
  transactions,
}: {
  userId: number;
  /** Non-transfer rows with `payee` included. */
  transactions: Transactions[];
}): Promise<Map<RecordId, RecordId>> => {
  if (!transactions.length) return new Map();

  const [loans, lastLinkedAssets] = await Promise.all([
    loadLoans({ userId }),
    loadLastLinkedAssets({ userId, transactions }),
  ]);

  const suggestions = new Map<RecordId, RecordId>();
  for (const tx of transactions) {
    const merchant = extractRawFromTransaction({ externalData: tx.externalData, note: tx.note });
    const loan =
      tx.transactionType === TRANSACTION_TYPES.expense
        ? pickLoan({
            loans,
            payment: {
              amount: tx.amount,
              currencyCode: tx.currencyCode,
              dayOfMonth: tx.time.getUTCDate(),
              payeeId: tx.payeeId,
              text: normalizePayeeName({ raw: [tx.payee?.name, merchant, tx.note].filter(Boolean).join(' ') }),
            },
          })
        : null;

    const accountId = loan?.accountId ?? (tx.payeeId ? lastLinkedAssets.get(tx.payeeId) : undefined);
    if (accountId) suggestions.set(tx.id, accountId);
  }
  return suggestions;
};
