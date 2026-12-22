import { ACCOUNT_TYPES, type ReconciliationRestoreResponse, type RecordId } from '@bt/shared/types';
import { t } from '@i18n/index';
import { NotFoundError } from '@js/errors';
import Accounts from '@models/accounts.model';
import { findTransactions, updateTransactions } from '@models/transactions-query';
import { reconciliationRemovedWhere } from '@models/transactions-query/deletion-where';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { rejectIfAny, scheduleRevalueOfAccounts } from './helpers';

export const restoreTransactions = withTransaction(
  async ({
    userId,
    transactionIds,
  }: {
    userId: number;
    transactionIds: RecordId[];
  }): Promise<ReconciliationRestoreResponse> => {
    const rows = await findTransactions({
      where: { id: { [Op.in]: transactionIds }, deletedAt: { [Op.ne]: null }, ...reconciliationRemovedWhere },
      paranoid: false,
      planned: 'include',
      access: { creator: userId },
      balanceAdjustments: 'include',
      completeness: 'all',
      lock: true,
    });

    if (rows.length !== transactionIds.length) {
      throw new NotFoundError({ message: t({ key: 'transactions.notFound' }) });
    }

    const accounts = await Accounts.findAll({
      where: { id: { [Op.in]: [...new Set(rows.map((row) => row.accountId))] }, userId },
      attributes: ['id', 'type'],
    });
    const accountTypeById = new Map(accounts.map((account) => [account.id, account.type]));
    rejectIfAny({
      rows: rows.filter((row) => {
        const accountType = accountTypeById.get(row.accountId);
        const isManualRowOnBankAccount =
          row.accountType === ACCOUNT_TYPES.system && !!accountType && accountType !== ACCOUNT_TYPES.system;
        return accountType !== row.accountType && !isManualRowOnBankAccount;
      }),
      key: 'transactions.reconciliation.accountDisconnected',
    });

    await updateTransactions({
      values: { deletedAt: null, mergedIntoId: null, deletionReason: null },
      where: { id: { [Op.in]: transactionIds } },
      paranoid: false,
      planned: 'include',
      access: { creator: userId },
      balanceAdjustments: 'include',
    });
    await scheduleRevalueOfAccounts({ rows });

    return { restoredIds: transactionIds };
  },
);
