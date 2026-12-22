import { type RecordId, TRANSACTION_TRANSFER_NATURE } from '@bt/shared/types';
import { t } from '@i18n/index';
import { ValidationError } from '@js/errors';
import { logger } from '@js/utils/logger';
import { findTransactions, updateTransactions } from '@models/transactions-query';
import * as Transactions from '@models/transactions.model';
import { withTransaction } from '@root/services/common/with-transaction';
import { categoryIdOrOwnerDefault } from '@services/categories/owned-category';
import { assertTxWriteAccess } from '@services/sharing/auth/authorize-account-write.service';
import { Op } from 'sequelize';

export const unlinkTransferTransactions = withTransaction(
  async (payload: { userId: number; transferIds: string[] }): Promise<Transactions.default[]> => {
    try {
      // Fetch all rows for the given transferIds without a userId filter – both sides of a
      // shared-account transfer can belong to different users. The per-tx auth gate below
      // verifies the caller has `write` on each side's parent account before mutating.
      const transactions = await findTransactions({
        planned: 'include',
        access: 'unscoped-internal',
        balanceAdjustments: 'include',
        completeness: 'all',
        where: { transferId: { [Op.in]: payload.transferIds } },
      });

      const categoryIds = new Map<string, RecordId | undefined>();
      for (const tx of transactions) {
        const { ownerUserId } = await assertTxWriteAccess({
          userId: payload.userId,
          tx,
          notFoundKey: 'transactions.linkCannotFind',
        });
        categoryIds.set(tx.id, await categoryIdOrOwnerDefault({ categoryId: tx.categoryId, ownerUserId }));
      }

      // Unlinking a loan payment would strand its income leg as a standalone tx
      // on the read-only loan account. Deleting the payment is the supported
      // undo (it restores the outstanding balance) — reject the unlink.
      if (transactions.some((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_to_loan)) {
        throw new ValidationError({ message: t({ key: 'transactions.loanAccountReadonly' }) });
      }

      const txIds = transactions.map((tx) => tx.id);
      for (const id of txIds) {
        const categoryId = categoryIds.get(id);
        await updateTransactions({
          planned: 'include',
          access: 'unscoped-internal',
          balanceAdjustments: 'include',
          values: {
            transferId: null,
            transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
            ...(categoryId && { categoryId }),
          },
          where: { id },
        });
      }

      const updatedTxs = await findTransactions({
        planned: 'include',
        access: 'unscoped-internal',
        balanceAdjustments: 'include',
        completeness: 'all',
        where: { id: { [Op.in]: txIds } },
      });

      return updatedTxs;
    } catch (err) {
      logger.error(err as Error);
      throw err;
    }
  },
);
