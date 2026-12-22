import {
  type BulkTransferPreviewResponse,
  type BulkTransferTarget,
  TRANSACTION_TRANSFER_NATURE,
  isDedicatedFlowAccountCategory,
} from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import Accounts from '@models/accounts.model';
import RefundTransactions from '@models/refund-transactions.model';
import TransactionSplits from '@models/transaction-splits.model';
import { findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';
import { assertNotValueTracked } from '@services/accounts/derived-balance-guard';
import { findCustomCurrencyCodes } from '@services/currencies/custom-currency-codes';
import { linkTransactionToPortfolio } from '@services/investments/portfolios/transfers/link-transaction-to-portfolio.service';
import { findPortfolioOrThrow } from '@services/investments/portfolios/transfers/transfer-validations';
import { authorizeAccountWrite } from '@services/sharing/auth/authorize-account-write.service';
import { Op } from 'sequelize';

import { findIdsInPayments } from './payment-legs';
import { updateTransaction } from './update-transaction';

const BULK_TRANSFER_MAX = 500;

interface BulkTransferParams {
  userId: number;
  transactionIds: string[];
  transfer: BulkTransferTarget;
}

const getDestinationAccount = async ({ userId, accountId }: { userId: number; accountId: string }) => {
  await authorizeAccountWrite({ userId, accountId });

  const account = await findOrThrowNotFound({
    query: Accounts.findByPk(accountId, { attributes: ['id', 'currencyCode', 'accountCategory'] }),
    message: t({ key: 'accounts.accountNotFoundForTransaction' }),
  });
  if (isDedicatedFlowAccountCategory(account.accountCategory)) {
    throw new ValidationError({ message: t({ key: 'transactions.bulkTransferAccountNotSupported' }) });
  }
  assertNotValueTracked({ category: account.accountCategory, errorKey: 'transactions.assetAccountReadonly' });

  return account;
};

/**
 * The selected rows that can become transfers. One row that throws while converting would roll back
 * the whole edit, so every such row is left out here.
 */
export const findConvertibleTransactions = async ({ userId, transactionIds, transfer }: BulkTransferParams) => {
  const destination =
    transfer.kind === 'account' ? await getDestinationAccount({ userId, accountId: transfer.accountId }) : null;
  if (transfer.kind === 'portfolio') {
    await findPortfolioOrThrow({ portfolioId: transfer.portfolioId, userId, role: 'generic' });
  }

  const transactions = await findTransactions({
    planned: 'include',
    access: { creator: userId },
    balanceAdjustments: 'include',
    completeness: 'all',
    where: { id: { [Op.in]: transactionIds } },
  });
  const ids = transactions.map((tx) => tx.id);

  const [ownedAccounts, splits, refundLinks, idsInPayments, customCodes] = await Promise.all([
    Accounts.findAll({
      where: { userId, id: { [Op.in]: transactions.map((tx) => tx.accountId) } },
      attributes: ['id'],
    }),
    TransactionSplits.findAll({ where: { transactionId: { [Op.in]: ids } }, attributes: ['transactionId'] }),
    RefundTransactions.findAll({
      where: { [Op.or]: [{ originalTxId: { [Op.in]: ids } }, { refundTxId: { [Op.in]: ids } }] },
      attributes: ['originalTxId', 'refundTxId'],
    }),
    findIdsInPayments({ transactionIds: ids }),
    findCustomCurrencyCodes({ codes: transactions.map((tx) => tx.currencyCode) }),
  ]);

  const ownedAccountIds = new Set<string>(ownedAccounts.map((account) => account.id));
  const blockedIds = new Set<string | null>([
    ...splits.map((split) => split.transactionId),
    ...refundLinks.flatMap((link) => [link.originalTxId, link.refundTxId]),
    ...idsInPayments,
  ]);

  const convertible = transactions.filter(
    (tx) =>
      tx.transferNature === TRANSACTION_TRANSFER_NATURE.not_transfer &&
      !tx.isPlanned &&
      ownedAccountIds.has(tx.accountId) &&
      !blockedIds.has(tx.id) &&
      // The other side of a transfer must carry a positive amount.
      (transfer.kind === 'out_of_wallet' || tx.amount.isPositive()) &&
      // Portfolios hold ISO currencies only.
      (transfer.kind !== 'portfolio' || !customCodes.has(tx.currencyCode)) &&
      (!destination || (tx.accountId !== destination.id && tx.currencyCode === destination.currencyCode)),
  );

  if (convertible.length > BULK_TRANSFER_MAX) {
    throw new ValidationError({
      message: t({ key: 'transactions.bulkTransferLimitExceeded', variables: { max: BULK_TRANSFER_MAX } }),
    });
  }

  return convertible;
};

export const previewBulkTransfer = async (params: BulkTransferParams): Promise<BulkTransferPreviewResponse> => {
  const convertible = await findConvertibleTransactions(params);

  return { convertibleCount: convertible.length };
};

/** Must run inside an open DB transaction, so a failing row rolls back the ones before it. */
export const convertToTransfers = async ({
  userId,
  transactions,
  transfer,
}: {
  userId: number;
  transactions: Transactions[];
  transfer: BulkTransferTarget;
}) => {
  for (const { id, amount } of transactions) {
    switch (transfer.kind) {
      case 'account':
        // Bank rows reject any amount, time, type or account in the payload, even an unchanged one.
        await updateTransaction({
          id,
          userId,
          transferNature: TRANSACTION_TRANSFER_NATURE.common_transfer,
          destinationAccountId: transfer.accountId,
          destinationAmount: amount,
        });
        break;
      case 'out_of_wallet':
        await updateTransaction({ id, userId, transferNature: TRANSACTION_TRANSFER_NATURE.transfer_out_wallet });
        break;
      case 'portfolio':
        await linkTransactionToPortfolio({
          userId,
          transactionId: id,
          portfolioId: transfer.portfolioId,
          affectsCash: transfer.affectsCash,
        });
        break;
      default:
        transfer satisfies never;
    }
  }
};
