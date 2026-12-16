import Accounts from '@models/accounts.model';
import type Transactions from '@models/transactions.model';
import { SEAM_ACCOUNT_ATTRIBUTES, isUserRow } from '@services/accounts/seam';
import { Op } from 'sequelize';

/** Flags each balance adjustment the server refuses to edit or delete; only adjustments cost a query. */
export const attachLockedBalanceAdjustments = async ({ transactions }: { transactions: Transactions[] }) => {
  const accountIds = [
    ...new Set(transactions.filter((tx) => tx.externalData?.balanceAdjustment === true).map((tx) => tx.accountId)),
  ];
  const accounts = accountIds.length
    ? await Accounts.findAll({ where: { id: { [Op.in]: accountIds } }, attributes: ['id', ...SEAM_ACCOUNT_ATTRIBUTES] })
    : [];
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  for (const tx of transactions) {
    const account = accountById.get(tx.accountId);
    Object.assign(tx, {
      isLockedBalanceAdjustment:
        tx.externalData?.balanceAdjustment === true && !!account && !isUserRow({ account, transaction: tx }),
    });
  }
};
