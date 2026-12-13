import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { count: jest.fn() } }));
jest.mock('@models/transactions.model', () => ({ findWithFilters: jest.fn() }));
jest.mock('@services/categories/get-accessible-category-map.service', () => ({
  getAccessibleCategoryMap: jest.fn(),
}));
jest.mock('@services/sharing/auth/get-accessible-account-ids.service', () => ({
  getAccessibleAccountIdsForUser: jest.fn(),
}));
jest.mock('@services/sharing/auth/get-accessible-tracker-ids.service', () => ({
  getAccessibleTrackerIdsForUser: jest.fn(),
}));
jest.mock('@services/transactions/payment-legs', () => ({
  attachPaymentParts: jest.fn(),
}));
jest.mock('@services/transactions/matched-legs', () => ({
  getMatchedShares: jest.fn(),
}));
jest.mock('@services/currencies/effective-currency', () => ({}));

import { type RecordId } from '@bt/shared/types';
import * as Transactions from '@models/transactions.model';
import { getAccessibleCategoryMap } from '@services/categories/get-accessible-category-map.service';
import { getAccessibleAccountIdsForUser } from '@services/sharing/auth/get-accessible-account-ids.service';
import { getMatchedShares } from '@services/transactions/matched-legs';
import { attachPaymentParts } from '@services/transactions/payment-legs';

import { getTransactions } from './get-transactions';

const PARENT_ID = '11111111-1111-4111-8111-111111111111' as RecordId;
const CHILD_ID = '22222222-2222-4222-8222-222222222222' as RecordId;
const OTHER_ID = '33333333-3333-4333-8333-333333333333' as RecordId;
const ACCOUNT_ID = '44444444-4444-4444-8444-444444444444' as RecordId;

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(getAccessibleAccountIdsForUser).mockResolvedValue([ACCOUNT_ID]);
  jest.mocked(Transactions.findWithFilters).mockResolvedValue([]);
  jest.mocked(attachPaymentParts).mockImplementation(async ({ transactions }) => transactions);
  jest.mocked(getMatchedShares).mockResolvedValue(new Map());
});

describe('getTransactions excludedCategoryIds', () => {
  it('expands excludedCategoryIds to accessible descendants before querying', async () => {
    const categories = [
      { id: PARENT_ID, name: 'Investments', color: '#111111', parentId: null },
      { id: CHILD_ID, name: 'Dividends', color: '#222222', parentId: PARENT_ID },
      { id: OTHER_ID, name: 'Groceries', color: '#333333', parentId: null },
    ];
    jest.mocked(getAccessibleCategoryMap).mockResolvedValue({
      categories,
      byId: new Map(categories.map((cat) => [cat.id, cat])),
    });

    await getTransactions({ userId: 7, excludedCategoryIds: [PARENT_ID] });

    expect(getAccessibleCategoryMap).toHaveBeenCalledWith({ userId: 7 });
    expect(Transactions.findWithFilters).toHaveBeenCalledWith(
      expect.objectContaining({
        excludedCategoryIds: [PARENT_ID, CHILD_ID],
      }),
    );
  });

  it('skips loading the category map when excludedCategoryIds is empty or omitted', async () => {
    await getTransactions({ userId: 7 });
    await getTransactions({ userId: 7, excludedCategoryIds: [] });

    expect(getAccessibleCategoryMap).not.toHaveBeenCalled();
  });
});
