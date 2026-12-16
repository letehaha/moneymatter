import { ACCOUNT_TYPES } from '@bt/shared/types';
import type Accounts from '@models/accounts.model';
import { findOneTransaction } from '@models/transactions-query';
import { getLinkDayStart, getLinkedAt, getSeamStart } from '@services/accounts/seam';
import { Op } from 'sequelize';

/**
 * Where an incremental sync resumes: the newest live bank row at or before `to`, else the newest trashed one,
 * else the link-day seam start, else the link moment of a linked account holding any row. A manual row never anchors:
 * one newer than the last bank row would skip the bank rows between. Null backfills.
 */
export const findSyncAnchor = async ({ account, to }: { account: Accounts; to: Date }): Promise<Date | null> => {
  const query: Parameters<typeof findOneTransaction>[0] = {
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    where: { accountId: account.id, time: { [Op.lte]: to } },
    order: [['time', 'DESC']],
  };
  const bankQuery = { ...query, where: { ...query.where, accountType: { [Op.ne]: ACCOUNT_TYPES.system } } };
  const latestBankRow =
    (await findOneTransaction(bankQuery)) ?? (await findOneTransaction({ ...bankQuery, paranoid: false }));
  if (latestBankRow) return new Date(latestBankRow.time);

  // Only a link-day seam: a bank-created account's seam sits before its bank rows, and without any it backfills.
  const seamStart = getLinkDayStart({ externalData: account.externalData }) && getSeamStart({ account });
  if (seamStart) return seamStart;

  const linkedAt = getLinkedAt({ externalData: account.externalData });
  return linkedAt && (await findOneTransaction({ ...query, paranoid: false })) ? linkedAt : null;
};
