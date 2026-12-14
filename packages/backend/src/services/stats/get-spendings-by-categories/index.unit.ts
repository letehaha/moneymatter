import { type RecordId, TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@services/common/with-transaction', () => ({
  __esModule: true,
  withTransaction: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));
jest.mock('@services/categories/get-accessible-category-map.service', () => ({
  __esModule: true,
  getAccessibleCategoryMap: jest.fn(),
}));
jest.mock('../get-expenses-history', () => ({
  __esModule: true,
  getExpensesHistory: jest.fn(),
}));
jest.mock('../category-allocation', () => {
  const actual = jest.requireActual('../category-allocation') as Record<string, unknown>;
  return {
    ...actual,
    computeCategoryAllocations: jest.fn(),
    resolveRefundPairs: jest.fn(),
  };
});

/* eslint-disable import/first */
import {
  type AccessibleCategoryInfo,
  getAccessibleCategoryMap,
} from '@services/categories/get-accessible-category-map.service';

import { computeCategoryAllocations, resolveRefundPairs } from '../category-allocation';
import { getExpensesHistory } from '../get-expenses-history';
import {
  getMonthlySpendingsByCategoriesByType,
  getSpendingsByCategories,
  getSpendingsByCategoriesByType,
} from './index';
/* eslint-enable import/first */

const getCategoryMapMock = jest.mocked(getAccessibleCategoryMap);
const getExpensesHistoryMock = jest.mocked(getExpensesHistory);
const computeAllocationsMock = jest.mocked(computeCategoryAllocations);
const resolveRefundPairsMock = jest.mocked(resolveRefundPairs);

const rootFood: AccessibleCategoryInfo = { id: 'cat-food' as RecordId, name: 'Food', color: '#ff0000', parentId: null };
const subCoffee: AccessibleCategoryInfo = {
  id: 'cat-coffee' as RecordId,
  name: 'Coffee',
  color: '#aa0000',
  parentId: 'cat-food' as RecordId,
};
const rootSalary: AccessibleCategoryInfo = {
  id: 'cat-salary' as RecordId,
  name: 'Salary',
  color: '#00ff00',
  parentId: null,
};

const categoryMapFixture = {
  categories: [rootFood, subCoffee, rootSalary],
  byId: new Map<RecordId, AccessibleCategoryInfo>([
    [rootFood.id, rootFood],
    [subCoffee.id, subCoffee],
    [rootSalary.id, rootSalary],
  ]),
};

beforeEach(() => {
  jest.clearAllMocks();
  getCategoryMapMock.mockResolvedValue(categoryMapFixture);
  getExpensesHistoryMock.mockResolvedValue([]);
  computeAllocationsMock.mockResolvedValue({ base: [], refunds: [] });
  resolveRefundPairsMock.mockResolvedValue([]);
});

describe('get-spendings-by-categories single-pass and SQL category pushdown', () => {
  it('fetches both transaction types in a single pass for getSpendingsByCategoriesByType and gates refund tags', async () => {
    const expenseTx = {
      id: 'tx-exp',
      accountId: 'acc-1',
      time: new Date('2026-01-10T12:00:00Z'),
      amount: Money.fromDecimal('100'),
      refAmount: Money.fromDecimal('100'),
      currencyCode: 'USD',
      categoryId: subCoffee.id,
      refundLinked: true,
      transactionType: TRANSACTION_TYPES.expense,
    };
    const incomeTx = {
      id: 'tx-inc',
      accountId: 'acc-1',
      time: new Date('2026-01-12T12:00:00Z'),
      amount: Money.fromDecimal('25'),
      refAmount: Money.fromDecimal('25'),
      currencyCode: 'USD',
      categoryId: rootSalary.id,
      refundLinked: true,
      transactionType: TRANSACTION_TYPES.income,
    };

    getExpensesHistoryMock.mockResolvedValue([expenseTx, incomeTx] as never);
    computeAllocationsMock.mockResolvedValue({
      base: [
        {
          transactionId: 'tx-exp',
          categoryId: subCoffee.id,
          minor: 10000,
          time: expenseTx.time,
          transactionType: TRANSACTION_TYPES.expense,
          tagIds: [],
        },
        {
          transactionId: 'tx-inc',
          categoryId: rootSalary.id,
          minor: 2500,
          time: incomeTx.time,
          transactionType: TRANSACTION_TYPES.income,
          tagIds: [],
        },
      ],
      refunds: [],
    });
    resolveRefundPairsMock.mockResolvedValue([
      {
        minor: 2500,
        expenseTxId: 'tx-exp',
        incomeTxId: 'tx-inc',
        expenseTime: expenseTx.time,
        incomeTime: incomeTx.time,
        expenseCategoryId: subCoffee.id,
        incomeCategoryId: rootSalary.id,
        expenseInScope: true,
        incomeInScope: true,
        expenseTagIds: [],
        incomeTagIds: [],
      },
    ]);

    const result = await getSpendingsByCategoriesByType({
      userId: 1,
      from: '2026-01-01',
      to: '2026-01-31',
      decimals: 2,
    });

    expect(getExpensesHistoryMock).toHaveBeenCalledTimes(1);
    expect(getExpensesHistoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        transactionTypes: [TRANSACTION_TYPES.expense, TRANSACTION_TYPES.income],
      }),
    );
    expect(getCategoryMapMock).toHaveBeenCalledTimes(1);
    expect(computeAllocationsMock).toHaveBeenCalledWith(
      expect.objectContaining({ applyRefunds: false, filters: { tagIds: undefined, excludedTagIds: undefined } }),
    );
    expect(resolveRefundPairsMock).toHaveBeenCalledWith(expect.objectContaining({ includeTags: false }));

    expect(result).toEqual({
      'cat-food': { name: 'Food', color: '#ff0000', expense: 7500, income: 0 },
      'cat-salary': { name: 'Salary', color: '#00ff00', expense: 0, income: 0 },
    });
  });

  it('enables refund tags when tag filters are active and isolates countedTxIds per type', async () => {
    const expenseTx = {
      id: 'tx-exp',
      accountId: 'acc-1',
      time: new Date('2026-01-10T12:00:00Z'),
      amount: Money.fromDecimal('100'),
      refAmount: Money.fromDecimal('100'),
      currencyCode: 'USD',
      categoryId: rootFood.id,
      refundLinked: true,
      transactionType: TRANSACTION_TYPES.expense,
    };
    getExpensesHistoryMock.mockResolvedValue([expenseTx] as never);
    // Only the expense leg matched tag-1; no income base leg is counted.
    computeAllocationsMock.mockResolvedValue({
      base: [
        {
          transactionId: 'tx-exp',
          categoryId: rootFood.id,
          minor: 10000,
          time: expenseTx.time,
          transactionType: TRANSACTION_TYPES.expense,
          tagIds: ['tag-1'],
        },
      ],
      refunds: [],
    });
    resolveRefundPairsMock.mockResolvedValue([
      {
        minor: 2000,
        expenseTxId: 'tx-exp',
        incomeTxId: 'tx-uncounted-inc',
        expenseTime: expenseTx.time,
        incomeTime: expenseTx.time,
        expenseCategoryId: rootFood.id,
        incomeCategoryId: rootSalary.id,
        expenseInScope: true,
        incomeInScope: true,
        expenseTagIds: ['tag-1'],
        incomeTagIds: ['tag-1'],
      },
    ]);

    const result = await getSpendingsByCategoriesByType({
      userId: 1,
      from: '2026-01-01',
      to: '2026-01-31',
      tagIds: ['tag-1'],
      decimals: 2,
    });

    expect(resolveRefundPairsMock).toHaveBeenCalledWith(expect.objectContaining({ includeTags: true }));
    expect(result).toEqual({
      'cat-food': { name: 'Food', color: '#ff0000', expense: 8000, income: 0 },
    });
  });

  it('expands categoryIds to descendants, pushes them to SQL, and short-circuits allocation when empty while pre-seeding selected categories', async () => {
    const result = await getSpendingsByCategories({
      userId: 1,
      from: '2026-01-01',
      to: '2026-01-31',
      categoryIds: [rootFood.id],
      decimals: 2,
    });

    expect(getCategoryMapMock).toHaveBeenCalledTimes(1);
    expect(getExpensesHistoryMock).toHaveBeenCalledWith(
      expect.objectContaining({
        expandedCategoryIds: expect.arrayContaining([rootFood.id, subCoffee.id]),
        transactionTypes: [TRANSACTION_TYPES.expense],
      }),
    );
    expect(computeAllocationsMock).not.toHaveBeenCalled();
    expect(resolveRefundPairsMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      'cat-food': { name: 'Food', color: '#ff0000', amount: 0 },
    });
  });

  it('buckets both types in a single pass for getMonthlySpendingsByCategoriesByType', async () => {
    const janExp = {
      id: 'tx-jan',
      accountId: 'acc-1',
      time: new Date('2026-01-15T12:00:00Z'),
      amount: Money.fromDecimal('50'),
      refAmount: Money.fromDecimal('50'),
      currencyCode: 'USD',
      categoryId: rootFood.id,
      refundLinked: false,
      transactionType: TRANSACTION_TYPES.expense,
    };
    const febInc = {
      id: 'tx-feb',
      accountId: 'acc-1',
      time: new Date('2026-02-15T12:00:00Z'),
      amount: Money.fromDecimal('300'),
      refAmount: Money.fromDecimal('300'),
      currencyCode: 'USD',
      categoryId: rootSalary.id,
      refundLinked: false,
      transactionType: TRANSACTION_TYPES.income,
    };

    getExpensesHistoryMock.mockResolvedValue([janExp, febInc] as never);
    computeAllocationsMock.mockResolvedValue({
      base: [
        {
          transactionId: 'tx-jan',
          categoryId: rootFood.id,
          minor: 5000,
          time: janExp.time,
          transactionType: TRANSACTION_TYPES.expense,
          tagIds: [],
        },
        {
          transactionId: 'tx-feb',
          categoryId: rootSalary.id,
          minor: 30000,
          time: febInc.time,
          transactionType: TRANSACTION_TYPES.income,
          tagIds: [],
        },
      ],
      refunds: [],
    });

    const result = await getMonthlySpendingsByCategoriesByType({
      userId: 1,
      from: '2026-01-01',
      to: '2026-02-28',
      decimals: 2,
    });

    expect(getExpensesHistoryMock).toHaveBeenCalledTimes(1);
    expect(getCategoryMapMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual([
      {
        month: '2026-01',
        categories: {
          'cat-food': { name: 'Food', color: '#ff0000', expense: 5000, income: 0 },
        },
      },
      {
        month: '2026-02',
        categories: {
          'cat-salary': { name: 'Salary', color: '#00ff00', expense: 0, income: 30000 },
        },
      },
    ]);
  });
});
