import { TRANSACTION_TRANSFER_NATURE, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type Transactions from '@models/transactions.model';

jest.mock('@services/stats/stats-transactions', () => ({ __esModule: true, statsTransactions: jest.fn() }));
jest.mock('@services/stats/category-allocation', () => ({ __esModule: true, resolveRefundPairs: jest.fn() }));
jest.mock('@services/loans/principal-spending', () => ({
  __esModule: true,
  getLoanPaymentNonPrincipalParts: jest.fn(),
}));

/* eslint-disable import/first */
import { getLoanPaymentNonPrincipalParts } from '@services/loans/principal-spending';
import { resolveRefundPairs } from '@services/stats/category-allocation';
import { statsTransactions } from '@services/stats/stats-transactions';

import { fetchSavingsTransactions } from './savings-transactions';
/* eslint-enable import/first */

const statsTransactionsMock = jest.mocked(statsTransactions);
const resolveRefundPairsMock = jest.mocked(resolveRefundPairs);
const nonPrincipalMock = jest.mocked(getLoanPaymentNonPrincipalParts);

const row = ({
  id,
  transactionType = TRANSACTION_TYPES.expense,
  transferNature = TRANSACTION_TRANSFER_NATURE.not_transfer,
  refAmount = 10,
}: {
  id: string;
  transactionType?: TRANSACTION_TYPES;
  transferNature?: TRANSACTION_TRANSFER_NATURE;
  refAmount?: number;
}) => ({ id, transactionType, transferNature, refAmount: Money.fromDecimal(refAmount) }) as unknown as Transactions;

const fetch = () => fetchSavingsTransactions({ userId: 7, from: '2026-01-01', to: '2026-01-31', decimals: 2 });

beforeEach(() => {
  jest.clearAllMocks();
  resolveRefundPairsMock.mockResolvedValue([]);
  nonPrincipalMock.mockResolvedValue(new Map());
});

describe('fetchSavingsTransactions', () => {
  it('reads intake and loan payments in one query, resolving refund pairs over the intake rows only', async () => {
    const income = row({ id: 'income', transactionType: TRANSACTION_TYPES.income });
    const expense = row({ id: 'expense' });
    const interestOnly = row({ id: 'loan-interest', transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan });
    const principalOnly = row({ id: 'loan-principal', transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan });
    const crossCurrency = row({ id: 'loan-fx', transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan });
    statsTransactionsMock.mockResolvedValue({
      rows: [interestOnly, income, principalOnly, expense, crossCurrency],
      refundPairs: [],
    });
    const pairs = [{ expenseTxId: 'expense' }] as unknown as Awaited<ReturnType<typeof resolveRefundPairs>>;
    resolveRefundPairsMock.mockResolvedValue(pairs);
    nonPrincipalMock.mockResolvedValue(
      new Map([
        ['loan-interest', { refAmount: Money.fromDecimal(1.5), amount: Money.fromDecimal(1.5) }],
        ['loan-principal', { refAmount: Money.zero(), amount: Money.zero() }],
      ]),
    );

    const result = await fetch();

    expect(statsTransactionsMock).toHaveBeenCalledTimes(1);
    expect(statsTransactionsMock.mock.calls[0]![0]).toMatchObject({ refunds: 'ignore', loanPrincipal: 'gross' });
    expect(resolveRefundPairsMock).toHaveBeenCalledWith({
      transactions: [income, expense],
      decimals: 2,
      includeTags: false,
    });
    expect(nonPrincipalMock).toHaveBeenCalledWith({
      ids: ['loan-interest', 'loan-principal', 'loan-fx'],
      decimals: 2,
      scope: 'all',
    });
    expect(result.rows.map((r) => r.id)).toEqual(['income', 'expense', 'loan-interest']);
    expect(result.rows[2]!.refAmount.toNumber()).toBe(1.5);
    expect(result.refundPairs).toBe(pairs);
  });

  it('hands an empty id list to the loan lookup when there are no loan payments', async () => {
    statsTransactionsMock.mockResolvedValue({ rows: [row({ id: 'expense' })], refundPairs: [] });

    const result = await fetch();

    expect(nonPrincipalMock).toHaveBeenCalledWith({ ids: [], decimals: 2, scope: 'all' });
    expect(result.rows.map((r) => r.id)).toEqual(['expense']);
  });
});
