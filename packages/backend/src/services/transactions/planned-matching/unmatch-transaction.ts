import { TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { findOrThrowNotFound } from '@common/utils/find-or-throw-not-found';
import { t } from '@i18n/index';
import { ConflictError, NotFoundError, ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import Balances from '@models/balances.model';
import Transactions from '@models/transactions.model';
import { getUserDefaultCategory } from '@models/users.model';
import { isLinkedToBank, lockAccountRow } from '@services/accounts/lock-account-row';
import { isBeforeSeam } from '@services/accounts/seam';
import { getAccountSyncStatus, isActiveSync } from '@services/bank-data-providers/sync/sync-status-tracker';
import { linkAndEmitSyncedTransactions } from '@services/bank-data-providers/utils/link-and-emit-synced-transactions';
import { retryOnDeadlock } from '@services/common/retry-on-deadlock';
import { withTransaction } from '@services/common/with-transaction';
import { startOfDay } from 'date-fns';

import { createTransaction } from '../create-transaction';
import { restoreMatchedRow } from './manual-match';

const unmatchInTransaction = withTransaction(async ({ userId, id }: { userId: number; id: string }) => {
  const notFound = t({ key: 'transactions.notFound' });
  const transaction = await findOrThrowNotFound({ query: Transactions.findOne({ where: { id } }), message: notFound });
  const { accountId } = transaction;

  // The account lock first, as unlink takes it: the bank row created below must not land on an unlinked account.
  const account = await lockAccountRow({ accountId, noKey: true });
  if (!account || account.userId !== userId) throw new NotFoundError({ message: notFound });

  // An inline sync reads rows before it locks the account, so it could still write bank fields onto the user's row.
  const syncStatus = await getAccountSyncStatus(account.id);
  if (syncStatus && isActiveSync({ status: syncStatus.status })) {
    throw new ConflictError({ message: t({ key: 'transactions.unmatchSyncRunning' }) });
  }

  const bankRow = isLinkedToBank({ account })
    ? await restoreMatchedRow({ row: transaction, accountType: account.type })
    : null;
  if (!bankRow) {
    throw new ValidationError({ message: t({ key: 'transactions.unmatchNotAllowed' }) });
  }

  // The day of a bank row from the seam on already holds the bank's figure; creating the row
  // again would overwrite it with the row's own balance, which need not close that day.
  const day = startOfDay(bankRow.time);
  const keepsDay = !isBeforeSeam({ account, time: bankRow.time });
  const dayRow = keepsDay ? await Balances.findOne({ where: { accountId, date: day } }) : null;

  const { note, location, originalAmount, originalCurrencyCode, ...bankValues } = bankRow;
  const [bankTransaction] = await createTransaction({
    ...bankValues,
    note: note ?? undefined,
    location: location ?? undefined,
    originalAmount: originalAmount ?? undefined,
    originalCurrencyCode: originalCurrencyCode ?? undefined,
    accountId,
    userId,
    categoryId: await getUserDefaultCategory({ id: userId }),
    transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
    matchManual: false,
  });

  if (dayRow) {
    await Balances.updateAccountBalance({ accountId, date: day, refBalance: dayRow.amount });
  } else if (keepsDay) {
    await Balances.destroy({ where: { accountId, date: day } });
  }

  return { transaction, bankTransaction };
});

/**
 * Splits a merged row again: the user's row goes back to what they typed, and the bank row is
 * created anew from its current bank values, keeping the bank id so the next sync finds it.
 */
export const unmatchTransaction = async ({ userId, id }: { userId: number; id: string }) => {
  const result = await retryOnDeadlock({ fn: () => unmatchInTransaction({ userId, id }) });

  const { bankTransaction } = result;
  // The unmatch is committed; a failure here must not report it as failed.
  try {
    await linkAndEmitSyncedTransactions({
      userId,
      accountId: bankTransaction.accountId,
      transactionIds: [bankTransaction.id],
    });
  } catch (error) {
    logger.error(
      { message: 'Linking or emitting the unmatched bank transaction failed', error: error as Error },
      {
        code: 'UNMATCH_LINK_AND_EMIT_FAILED',
        userId,
        transactionId: id,
        bankTransactionId: bankTransaction.id,
        accountId: bankTransaction.accountId,
      },
    );
  }

  return result;
};
