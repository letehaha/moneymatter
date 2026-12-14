import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/connection', () => ({
  __esModule: true,
  connection: { sequelize: { query: jest.fn() } },
}));

/* eslint-disable import/first */
import { connection } from '@models/connection';

import { applyLoanPrincipalSpending } from './principal-spending';
/* eslint-enable import/first */

const queryMock = jest.mocked(connection.sequelize.query) as unknown as jest.Mock<
  (sql: string, options?: { replacements?: { ids: string[] } }) => Promise<unknown[]>
>;

beforeEach(() => {
  jest.clearAllMocks();
  queryMock.mockResolvedValue([]);
});

describe('applyLoanPrincipalSpending', () => {
  it('skips the DB query when no row is a principal-excluded loan cash leg', async () => {
    const rows = [
      {
        id: 'tx-regular',
        refAmount: Money.fromDecimal('50'),
        amount: Money.fromDecimal('50'),
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: false,
      },
      {
        id: 'tx-loan-income',
        refAmount: Money.fromDecimal('100'),
        amount: Money.fromDecimal('100'),
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        transactionType: TRANSACTION_TYPES.income,
        countPrincipalAsSpending: false,
      },
      {
        id: 'tx-loan-counted',
        refAmount: Money.fromDecimal('200'),
        amount: Money.fromDecimal('200'),
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: true,
      },
    ];

    const result = await applyLoanPrincipalSpending({ rows, decimals: 2 });

    expect(queryMock).not.toHaveBeenCalled();
    expect(result).toBe(rows);
  });

  it('queries only qualifying loan cash legs, rewrites refAmount and amount, and keeps unmatched rows intact', async () => {
    queryMock.mockResolvedValue([
      { id: 'tx-loan-interest', refAmount: '12.50', amount: '10.25' },
      { id: 'tx-loan-zero', refAmount: '0', amount: '0' },
    ]);

    const rows = [
      {
        id: 'tx-regular',
        refAmount: Money.fromDecimal('50'),
        amount: Money.fromDecimal('50'),
        transferNature: TRANSACTION_TRANSFER_NATURE.not_transfer,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: false,
      },
      {
        id: 'tx-loan-interest',
        refAmount: Money.fromDecimal('100'),
        amount: Money.fromDecimal('80'),
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: false,
      },
      {
        id: 'tx-loan-cross-currency',
        refAmount: Money.fromDecimal('60'),
        amount: null,
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: false,
      },
      {
        id: 'tx-loan-zero',
        refAmount: Money.fromDecimal('80'),
        amount: Money.fromDecimal('80'),
        transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
        transactionType: TRANSACTION_TYPES.expense,
        countPrincipalAsSpending: false,
      },
    ];

    const result = await applyLoanPrincipalSpending({ rows, decimals: 2 });

    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(queryMock.mock.calls[0]![1]?.replacements?.ids).toEqual([
      'tx-loan-interest',
      'tx-loan-cross-currency',
      'tx-loan-zero',
    ]);
    expect(
      result.map((row) => ({
        id: row.id,
        refAmount: row.refAmount.toNumber(),
        amount: row.amount?.toNumber() ?? null,
      })),
    ).toEqual([
      { id: 'tx-regular', refAmount: 50, amount: 50 },
      { id: 'tx-loan-interest', refAmount: 12.5, amount: 10.25 },
      { id: 'tx-loan-cross-currency', refAmount: 60, amount: null },
    ]);
  });

  it('still queries rows whose filter fields were not projected', async () => {
    const rows = [{ id: 'tx-unprojected', refAmount: Money.fromDecimal('100') }];

    await applyLoanPrincipalSpending({ rows, decimals: 2 });

    expect(queryMock).toHaveBeenCalledTimes(1);
    expect(queryMock.mock.calls[0]![1]?.replacements?.ids).toEqual(['tx-unprojected']);
  });
});
