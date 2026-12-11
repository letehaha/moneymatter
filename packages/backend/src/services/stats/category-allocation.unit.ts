import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

// The engine only needs the models as call targets; stubbing them keeps this run free of the
// database connection their real import graph opens.
jest.mock('@models/refund-transactions.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/transaction-splits.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/transaction-split-tags.model', () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) },
}));
jest.mock('@models/transaction-tags.model', () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) },
}));
jest.mock('@models/transactions-query', () => ({ __esModule: true, findTransactions: jest.fn() }));

/* eslint-disable import/first */
import RefundTransactions from '@models/refund-transactions.model';
import TransactionSplitTags from '@models/transaction-split-tags.model';
import TransactionSplits from '@models/transaction-splits.model';
import TransactionTags from '@models/transaction-tags.model';

import {
  allocateTransaction,
  computeCategoryAllocations,
  loadTransactionLegs,
  refundLegs,
  resolveRefundPairs,
} from './category-allocation';
/* eslint-enable import/first */

const splitsFindAll = jest.mocked(TransactionSplits.findAll) as unknown as jest.Mock<() => Promise<unknown[]>>;
const refundsFindAll = jest.mocked(RefundTransactions.findAll) as unknown as jest.Mock<() => Promise<unknown[]>>;
const txTagsFindAll = jest.mocked(TransactionTags.findAll) as unknown as jest.Mock<() => Promise<unknown[]>>;
const splitTagsFindAll = jest.mocked(TransactionSplitTags.findAll) as unknown as jest.Mock<() => Promise<unknown[]>>;

const buildTransaction = ({
  id,
  refAmount,
  categoryId = 'cat-a',
  transactionType = TRANSACTION_TYPES.expense,
  refundLinked = false,
}: {
  id: string;
  refAmount: string;
  categoryId?: string;
  transactionType?: TRANSACTION_TYPES;
  refundLinked?: boolean;
}) => ({
  id,
  amount: Money.fromDecimal(refAmount),
  refAmount: Money.fromDecimal(refAmount),
  categoryId: categoryId as RecordId,
  transactionType,
  time: '2026-01-10T12:00:00.000Z',
  refundLinked,
});

beforeEach(() => {
  jest.clearAllMocks();
  splitsFindAll.mockResolvedValue([]);
  refundsFindAll.mockResolvedValue([]);
});

describe('computeCategoryAllocations minor units', () => {
  it.each([
    [3, '1.234', 1234],
    [2, '1.234', 123],
    [0, '1500', 1500],
  ])('converts at %s decimals: %s -> %s minor units', async (decimals, refAmount, minor) => {
    const { base } = await computeCategoryAllocations({
      transactions: [buildTransaction({ id: 'tx-1', refAmount })],
      applyRefunds: false,
      decimals,
    });

    expect(base.map((leg) => leg.minor)).toEqual([minor]);
  });

  it('gives the primary category what the splits leave at 3 decimals', async () => {
    splitsFindAll.mockResolvedValue([
      {
        id: 'split-1',
        transactionId: 'tx-1',
        categoryId: 'cat-b',
        amount: Money.fromDecimal('0.5'),
        refAmount: Money.fromDecimal('0.5'),
      },
    ]);

    const { base } = await computeCategoryAllocations({
      transactions: [buildTransaction({ id: 'tx-1', refAmount: '1.234' })],
      applyRefunds: false,
      decimals: 3,
    });

    expect(base).toEqual([
      expect.objectContaining({ categoryId: 'cat-a', minor: 734 }),
      expect.objectContaining({ categoryId: 'cat-b', minor: 500 }),
    ]);
  });
});

describe('allocateTransaction rounding', () => {
  // 5.00 native at 0.333 rounds to 1.67 on each split, so the splits' refs add up to 3.34.
  const splits = [
    {
      id: 'split-1',
      categoryId: 'cat-b' as RecordId,
      amount: Money.fromDecimal('5'),
      refAmount: Money.fromDecimal('1.67'),
      tagIds: [],
    },
    {
      id: 'split-2',
      categoryId: 'cat-c' as RecordId,
      amount: Money.fromDecimal('5'),
      refAmount: Money.fromDecimal('1.67'),
      tagIds: [],
    },
  ];
  const allocate = ({ amount, refMinor }: { amount: string; refMinor: number }) =>
    allocateTransaction({
      amount: Money.fromDecimal(amount),
      minor: refMinor,
      categoryId: 'cat-a' as RecordId,
      tagIds: [],
      splits,
      decimals: 2,
    }).map((leg) => ({ splitId: leg.splitId, minor: leg.minor, amount: leg.amount.toNumber() }));

  it.each([
    ['above', 335, 168],
    ['below', 333, 166],
  ])(
    'gives the last split the ref residue of a fully split transaction whose ref is %s the splits',
    (_, refMinor, lastMinor) => {
      const legs = allocate({ amount: '10', refMinor });

      expect(legs).toEqual([
        { splitId: 'split-1', minor: 167, amount: 5 },
        { splitId: 'split-2', minor: lastMinor, amount: 5 },
      ]);
      expect(legs.reduce((sum, leg) => sum + leg.minor, 0)).toBe(refMinor);
    },
  );

  it('keeps the primary leg while the native amount is not fully split, even with no ref left over', () => {
    const legs = allocate({ amount: '10.01', refMinor: 334 });

    expect(legs).toEqual([
      { splitId: null, minor: 0, amount: 0.01 },
      { splitId: 'split-1', minor: 167, amount: 5 },
      { splitId: 'split-2', minor: 167, amount: 5 },
    ]);
  });

  it('counts splits in full when they exceed the transaction amount', () => {
    const legs = allocate({ amount: '8', refMinor: 260 });

    expect(legs).toEqual([
      { splitId: 'split-1', minor: 167, amount: 5 },
      { splitId: 'split-2', minor: 167, amount: 5 },
    ]);
  });

  it('gives the primary leg of a partially split transaction the ref the splits leave', () => {
    const legs = allocate({ amount: '12', refMinor: 400 });

    expect(legs[0]).toEqual({ splitId: null, minor: 66, amount: 2 });
    expect(legs.reduce((sum, leg) => sum + leg.minor, 0)).toBe(400);
  });
});

describe('resolveRefundPairs minor units', () => {
  it('reports the refund magnitude with its third decimal', async () => {
    refundsFindAll.mockResolvedValue([
      { originalTxId: 'tx-1', refundTxId: 'tx-2', splitId: null, userId: 1, amount: null },
    ]);

    const pairs = await resolveRefundPairs({
      transactions: [
        buildTransaction({ id: 'tx-1', refAmount: '1.234', refundLinked: true }),
        buildTransaction({
          id: 'tx-2',
          refAmount: '0.778',
          categoryId: 'cat-b',
          transactionType: TRANSACTION_TYPES.income,
          refundLinked: true,
        }),
      ],
      decimals: 3,
    });

    expect(pairs).toEqual([
      expect.objectContaining({ minor: 778, expenseCategoryId: 'cat-a', incomeCategoryId: 'cat-b' }),
    ]);
  });
});

describe('resolveRefundPairs partial links', () => {
  it('rounds the linked share of the refund to the third decimal', async () => {
    // 1 of the refund's 3 native units links to the expense: 1.001 * 1 / 3 = 0.33366..., which
    // rounds half-up to 0.334 at 3 decimals.
    refundsFindAll.mockResolvedValue([
      { originalTxId: 'tx-1', refundTxId: 'tx-2', splitId: null, userId: 1, amount: Money.fromDecimal('1') },
    ]);

    const pairs = await resolveRefundPairs({
      transactions: [
        buildTransaction({ id: 'tx-1', refAmount: '1.234', refundLinked: true }),
        {
          ...buildTransaction({
            id: 'tx-2',
            refAmount: '1.001',
            categoryId: 'cat-b',
            transactionType: TRANSACTION_TYPES.income,
            refundLinked: true,
          }),
          amount: Money.fromDecimal('3'),
        },
      ],
      decimals: 3,
    });

    expect(pairs).toEqual([
      expect.objectContaining({ minor: 334, expenseCategoryId: 'cat-a', incomeCategoryId: 'cat-b' }),
    ]);
  });
});

describe('refundLegs', () => {
  const pair = {
    minor: 100,
    expenseTxId: 'tx-1',
    incomeTxId: 'tx-2',
    expenseTime: new Date('2026-01-10T12:00:00.000Z'),
    incomeTime: new Date('2026-01-11T12:00:00.000Z'),
    expenseCategoryId: 'cat-a',
    incomeCategoryId: 'cat-b',
    expenseInScope: true,
    incomeInScope: true,
    expenseTagIds: ['tag-1'],
    incomeTagIds: [],
  };

  it('nets a matching refund leg only against a transaction that kept a base leg', () => {
    const filters = { tagIds: ['tag-1'] };

    expect(
      refundLegs({ pairs: [pair], side: TRANSACTION_TYPES.expense, filters, countedTxIds: new Set(['tx-1']) }),
    ).toEqual([expect.objectContaining({ transactionId: 'tx-1', minor: -100 })]);
    expect(refundLegs({ pairs: [pair], side: TRANSACTION_TYPES.expense, filters, countedTxIds: new Set() })).toEqual(
      [],
    );
    expect(
      refundLegs({ pairs: [pair], side: TRANSACTION_TYPES.income, filters, countedTxIds: new Set(['tx-2']) }),
    ).toEqual([]);
  });
});

describe('tag query gating', () => {
  it('skips TransactionTags and TransactionSplitTags when no tag filters or withTagIds are set', async () => {
    splitsFindAll.mockResolvedValue([
      {
        id: 'split-1',
        transactionId: 'tx-1',
        categoryId: 'cat-b',
        amount: Money.fromDecimal('5'),
        refAmount: Money.fromDecimal('5'),
      },
    ]);
    refundsFindAll.mockResolvedValue([
      { originalTxId: 'tx-1', refundTxId: 'tx-2', splitId: 'split-1', userId: 1, amount: null },
    ]);

    const result = await computeCategoryAllocations({
      transactions: [
        buildTransaction({ id: 'tx-1', refAmount: '10', refundLinked: true }),
        buildTransaction({
          id: 'tx-2',
          refAmount: '3',
          categoryId: 'cat-c',
          transactionType: TRANSACTION_TYPES.income,
          refundLinked: true,
        }),
      ],
      applyRefunds: true,
      decimals: 2,
    });

    expect(txTagsFindAll).not.toHaveBeenCalled();
    expect(splitTagsFindAll).not.toHaveBeenCalled();
    expect(result.refunds).toHaveLength(1);
  });

  it('loads TransactionTags and TransactionSplitTags when tag filters are active', async () => {
    splitsFindAll.mockResolvedValue([
      {
        id: 'split-1',
        transactionId: 'tx-1',
        categoryId: 'cat-b',
        amount: Money.fromDecimal('5'),
        refAmount: Money.fromDecimal('5'),
      },
    ]);

    await computeCategoryAllocations({
      transactions: [buildTransaction({ id: 'tx-1', refAmount: '10' })],
      applyRefunds: false,
      decimals: 2,
      filters: { tagIds: ['tag-1'] },
    });

    expect(txTagsFindAll).toHaveBeenCalledTimes(1);
    expect(splitTagsFindAll).toHaveBeenCalledTimes(1);
  });

  it('loads refund and leg tags when withTagIds is true', async () => {
    refundsFindAll.mockResolvedValue([
      { originalTxId: 'tx-1', refundTxId: 'tx-2', splitId: 'split-1', userId: 1, amount: null },
    ]);

    await computeCategoryAllocations({
      transactions: [
        buildTransaction({ id: 'tx-1', refAmount: '10', refundLinked: true }),
        buildTransaction({
          id: 'tx-2',
          refAmount: '3',
          categoryId: 'cat-c',
          transactionType: TRANSACTION_TYPES.income,
          refundLinked: true,
        }),
      ],
      applyRefunds: true,
      decimals: 2,
      withTagIds: true,
    });

    expect(txTagsFindAll).toHaveBeenCalledTimes(2);
    expect(splitTagsFindAll).toHaveBeenCalledTimes(1);
  });

  it('loadTransactionLegs with split-rows queries TransactionTags only for rows that have splits', async () => {
    splitsFindAll.mockResolvedValue([
      {
        id: 'split-1',
        transactionId: 'tx-split',
        categoryId: 'cat-b',
        amount: Money.fromDecimal('5'),
        refAmount: Money.fromDecimal('5'),
      },
    ]);

    await loadTransactionLegs({
      rows: [
        buildTransaction({ id: 'tx-split', refAmount: '10' }),
        buildTransaction({ id: 'tx-unsplit', refAmount: '20' }),
      ],
      decimals: 2,
      txTags: 'split-rows',
    });

    expect(splitTagsFindAll).toHaveBeenCalledTimes(1);
    expect(txTagsFindAll).toHaveBeenCalledTimes(1);
    expect(txTagsFindAll).toHaveBeenCalledWith({ where: { transactionId: expect.anything() } });
  });
});
