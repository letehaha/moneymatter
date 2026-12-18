import { RESOURCE_TYPES, SHARE_PERMISSIONS } from '@bt/shared/types';
import * as Balances from '@models/balances.model';
import { canUserAccessResource } from '@services/sharing/auth/can-user-access-resource.service';
import { Op } from 'sequelize';

import { getLoanDebtStartByAccount, toBalanceDateKey } from './get-balance-history';
import { getWhereConditionForTime } from './utils';

/**
 * Retrieves the balances for the requested account for a user within a specified date range.
 * If no balance record is found for an account between the "from" and "to" dates,
 * and also no record before the "from" date, it uses the earliest record after the "to" date
 * (the opening balance), except for a loan range that ends before its debt starts.
 *
 * @param {Object} params - The parameters for fetching balances.
 * @param {number} params.userId - The ID of the user for whom balances are to be fetched.
 * @param {number} params.accountId - The ID of the account for which balances are to be fetched.
 * @param {string} [params.from] - The start date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @param {string} [params.to] - The end date (inclusive) of the date range in 'yyyy-mm-dd' format.
 * @returns {Promise<Balances.default[]>} - A promise that resolves to an array of balance records.
 * @throws {Error} - Throws an error if the database query fails.
 *
 * @example
 * const balances = await getBalanceHistoryForAccount({ userId: 1, accountId: 1 from: '2023-01-01', to: '2023-12-31' });
 */
export const getBalanceHistoryForAccount = async ({
  userId,
  from,
  to,
  accountId,
}: {
  userId: number;
  accountId: string;
  from?: string;
  to?: string;
}): Promise<Balances.default[]> => {
  try {
    let data: Balances.default[] = [];

    // Reachability, not ownership: a shared account's balance and transaction list are
    // already visible to the recipient, so its balance history has to be too. Still the
    // authorization gate — everything below trusts that this passed.
    const access = await canUserAccessResource({
      userId,
      resourceType: RESOURCE_TYPES.account,
      resourceId: accountId,
      requiredPermission: SHARE_PERMISSIONS.read,
    });
    if (!access.granted) {
      return data;
    }

    const dataAttributes = ['date', 'amount'];
    const balancesInRange = await Balances.default.findAll({
      where: { ...getWhereConditionForTime({ from, to, columnName: 'date' }), accountId },
      order: [['date', 'ASC']],
      attributes: dataAttributes,
    });

    data = balancesInRange;

    if (!balancesInRange.length) {
      let balanceRecord: Balances.default | undefined = undefined;

      if (from) {
        // Check for records before "from" date
        balanceRecord = (await Balances.default.findOne({
          where: {
            date: {
              [Op.lt]: new Date(from),
            },
            accountId,
          },
          order: [['date', 'DESC']],
          attributes: dataAttributes,
        }))!;
      }

      if (!balanceRecord && to) {
        const debtStart = (await getLoanDebtStartByAccount({ rows: [{ accountId }] })).get(accountId);
        // A loan holds no debt before it starts, so its earliest row must not back-fill that range.
        if (!debtStart || toBalanceDateKey(to) >= debtStart) {
          balanceRecord = (await Balances.default.findOne({
            where: { accountId, date: { [Op.gt]: new Date(to) } },
            order: [['date', 'ASC']],
            attributes: dataAttributes,
          }))!;
        }
      }

      if (balanceRecord) {
        // Combine the results
        data = [
          ...data,
          {
            accountId: balanceRecord.accountId,
            amount: balanceRecord.amount,
            date: new Date(to ?? from ?? new Date()),
          } as Balances.default,
        ];
      }
    }

    return data;
  } catch (err) {
    console.log(err);
    throw err;
  }
};
