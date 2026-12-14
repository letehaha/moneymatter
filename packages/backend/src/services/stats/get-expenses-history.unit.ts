import { TRANSACTION_TYPES } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Op } from 'sequelize';

jest.mock('@services/stats/stats-transactions', () => ({
  __esModule: true,
  statsTransactions: jest.fn(),
}));

/* eslint-disable import/first */
import { statsTransactions } from '@services/stats/stats-transactions';

import { getExpensesHistory } from './get-expenses-history';
/* eslint-enable import/first */

const statsTransactionsMock = jest.mocked(statsTransactions);

const CAT_A = '11111111-1111-4111-8111-111111111111';
const CAT_B = '22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  jest.clearAllMocks();
  statsTransactionsMock.mockResolvedValue({ rows: [], refundPairs: [] });
});

describe('getExpensesHistory', () => {
  it('pushes expandedCategoryIds down via legCategoryWhere, supports multiple transactionTypes, and omits order', async () => {
    await getExpensesHistory({
      userId: 7,
      from: '2026-01-01',
      to: '2026-01-31',
      transactionTypes: [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income],
      expandedCategoryIds: [CAT_A, CAT_B],
      decimals: 2,
    });

    const call = statsTransactionsMock.mock.calls[0]![0];
    expect(call.order).toBeUndefined();
    const fragments = (call.where as unknown as { [Op.and]: unknown[] })[Op.and];
    expect(fragments[0]).toEqual({
      transactionType: { [Op.in]: [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income] },
    });
    expect((fragments[1] as { val: string }).val).toContain(`"Transactions"."categoryId" IN ('${CAT_A}', '${CAT_B}')`);
    expect((fragments[1] as { val: string }).val).toContain('FROM "TransactionSplits"');
  });

  it('defaults to single expense type with equality predicate', async () => {
    await getExpensesHistory({ userId: 7, decimals: 2 });

    const call = statsTransactionsMock.mock.calls[0]![0];
    const fragments = (call.where as unknown as { [Op.and]: unknown[] })[Op.and];
    expect(fragments).toEqual([{ transactionType: TRANSACTION_TYPES.expense }]);
  });
});
