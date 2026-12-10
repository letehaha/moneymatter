import type { RecordId } from '@bt/shared/types';
import { TRANSACTION_TYPES } from '@bt/shared/types';
import { Money } from '@common/types/money';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/tracker-categories.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/tracker-tags.model', () => ({ __esModule: true, default: { findAll: jest.fn(async () => []) } }));
jest.mock('@services/stats/category-allocation', () => ({ __esModule: true, loadTransactionLegs: jest.fn() }));

/* eslint-disable import/first */
import TrackerCategories from '@models/tracker-categories.model';
import { loadTransactionLegs } from '@services/stats/category-allocation';

import type { TrackerRefundPair } from './refund-pairs';
import { loadTrackerLegs } from './tracker-legs';
/* eslint-enable import/first */

const legsMock = jest.mocked(loadTransactionLegs) as unknown as jest.Mock<() => Promise<unknown>>;
const ruleCategoriesMock = jest.mocked(TrackerCategories.findAll) as unknown as jest.Mock<() => Promise<unknown[]>>;

const leg = ({ splitId, categoryId }: { splitId: string | null; categoryId: string }) => ({
  splitId,
  categoryId: categoryId as RecordId,
  minor: 500,
  amount: Money.fromDecimal('5'),
  tagIds: [],
});

/** Fully split: no primary leg. */
const fullySplitLegs = [
  leg({ splitId: 'split-1', categoryId: 'cat-b' }),
  leg({ splitId: 'split-2', categoryId: 'cat-c' }),
];

const txData = {
  id: 'tx-1',
  amount: Money.fromDecimal('10'),
  refAmount: Money.fromDecimal('10'),
  transactionType: TRANSACTION_TYPES.expense,
  time: new Date('2026-01-10T12:00:00.000Z'),
  categoryId: 'cat-a' as RecordId,
};

const wholeRefund = { originalTx: txData, splitId: null } as unknown as TrackerRefundPair;

const resolve = async ({ rulesEnabled }: { rulesEnabled: boolean }) => {
  const { resolveRefundTarget } = await loadTrackerLegs({
    tracker: { id: 'tracker-1', rulesEnabled },
    transactions: [txData],
    decimals: 2,
  });
  return resolveRefundTarget({ pair: wholeRefund });
};

beforeEach(() => {
  jest.clearAllMocks();
  legsMock.mockResolvedValue(new Map([['tx-1', fullySplitLegs]]));
  ruleCategoriesMock.mockResolvedValue([]);
});

describe('loadTrackerLegs resolveRefundTarget', () => {
  it('nets a whole-transaction refund of a fully split transaction counted whole', async () => {
    expect(await resolve({ rulesEnabled: false })).toEqual({ categoryId: 'cat-a', counted: true });
  });

  it('skips a whole-transaction refund of a fully split transaction narrowed to some splits', async () => {
    ruleCategoriesMock.mockResolvedValue([{ categoryId: 'cat-b' }]);

    expect(await resolve({ rulesEnabled: true })).toEqual({ categoryId: 'cat-a', counted: false });
  });
});
