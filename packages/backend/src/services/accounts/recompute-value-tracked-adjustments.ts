import { ACCOUNT_TYPES, TRANSACTION_TYPES, isValueTrackedCategory } from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import Balances, { type TransactionChangePrevData } from '@models/balances.model';
import { type FindTransactionsOptions, findTransactions } from '@models/transactions-query';
import type Transactions from '@models/transactions.model';
import { calculateRefAmount } from '@services/calculate-ref-amount.service';
import { withTransaction } from '@services/common/with-transaction';
import { Op } from 'sequelize';

import { measureSpotRefBalance } from './measure-spot-ref-balance';
import { getValuationTarget } from './valuation-row';

const signedAmount = ({ transaction }: { transaction: Transactions }) =>
  transaction.transactionType === TRANSACTION_TYPES.income ? transaction.amount : transaction.amount.negate();

/** Ledger rows in replay order, which also decides which valuation of a day is the effective one. */
export const findRowsInReplayOrder = ({ where }: { where: FindTransactionsOptions['where'] }) =>
  findTransactions({
    planned: 'exclude',
    access: 'unscoped-internal',
    balanceAdjustments: 'include',
    completeness: 'all',
    where,
    order: [
      ['time', 'ASC'],
      ['createdAt', 'ASC'],
      ['id', 'ASC'],
    ],
  });

/**
 * Re-derives every valuation's amount on a value-tracked account: a valuation's delta is its
 * target minus the running balance before it. The caller holds the account row lock.
 * `excludeTransactionId` is a row that is still stored but leaving the ledger (a delete in progress).
 */
// ponytail: reads all of the account's transactions on every write; replay from the changed date if accounts grow large.
export const recomputeValueTrackedAdjustments = withTransaction(
  async ({ accountId, excludeTransactionId }: { accountId: string; excludeTransactionId?: string }): Promise<void> => {
    const account = await Accounts.findByPk(accountId);
    if (
      !account ||
      account.type !== ACCOUNT_TYPES.system ||
      !isValueTrackedCategory({ category: account.accountCategory })
    ) {
      return;
    }

    const rows = await findRowsInReplayOrder({
      where: { accountId, ...(excludeTransactionId ? { id: { [Op.ne]: excludeTransactionId } } : {}) },
    });

    let running = account.initialBalance;
    const changed: { row: Transactions; prev: TransactionChangePrevData }[] = [];

    for (const row of rows) {
      const target = getValuationTarget({ transaction: row });
      if (!target) {
        running = running.add(signedAmount({ transaction: row }));
        continue;
      }

      const delta = target.subtract(running);
      running = target;
      if (delta.equals(signedAmount({ transaction: row }))) continue;

      const prev = {
        accountId: row.accountId,
        time: row.time,
        transactionType: row.transactionType,
        refAmount: row.refAmount,
      };

      row.amount = delta.abs();
      row.transactionType = delta.isNegative() ? TRANSACTION_TYPES.expense : TRANSACTION_TYPES.income;
      // No fallback on a missing rate: the stored refAmount belongs to the previous amount and sign.
      row.refAmount = await calculateRefAmount({
        userId: row.userId,
        definitionOwnerUserId: account.userId,
        amount: row.amount,
        baseCode: row.currencyCode,
        quoteCode: row.refCurrencyCode,
        date: row.time,
      });
      await row.save({ hooks: false });
      changed.push({ row, prev });
    }

    if (!changed.length) return;

    const refCurrentBalance =
      (await measureSpotRefBalance({
        userId: account.userId,
        amount: running,
        baseCode: account.currencyCode,
        site: 'recomputeValueTrackedAdjustments',
      })) ?? account.refCurrentBalance;
    await Accounts.update({ currentBalance: running, refCurrentBalance }, { where: { id: accountId } });

    // After the account update: each call pins today's history row to the fresh spot balance.
    for (const { row, prev } of changed) {
      await Balances.handleTransactionChange({ data: row, prevData: prev });
    }
  },
);
