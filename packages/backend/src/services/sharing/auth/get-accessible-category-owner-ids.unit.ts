import { RESOURCE_TYPES } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Op } from 'sequelize';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/resource-shares.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/trackers.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/tracker-transactions.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/transactions-query', () => ({ __esModule: true, findTransactions: jest.fn() }));
jest.mock('@js/utils/logger', () => ({ __esModule: true, logger: { error: jest.fn() } }));

/* eslint-disable import/first */
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import ResourceShares from '@models/resource-shares.model';
import Trackers from '@models/trackers.model';

import { getAccessibleCategoryOwnerIds } from './get-accessible-category-owner-ids.service';
/* eslint-enable import/first */

const sharesFindAll = jest.mocked(ResourceShares.findAll) as unknown as jest.Mock<
  (opts?: unknown) => Promise<unknown[]>
>;
const accountsFindAll = jest.mocked(Accounts.findAll) as unknown as jest.Mock<(opts?: unknown) => Promise<unknown[]>>;
const trackersFindAll = jest.mocked(Trackers.findAll) as unknown as jest.Mock<(opts?: unknown) => Promise<unknown[]>>;
const loggerError = jest.mocked(logger.error);

beforeEach(() => {
  jest.clearAllMocks();
  sharesFindAll.mockResolvedValue([]);
  accountsFindAll.mockResolvedValue([]);
  trackersFindAll.mockResolvedValue([]);
});

describe('getAccessibleCategoryOwnerIds', () => {
  it('returns [userId] in a single accepted-only ResourceShares query when the user has no shares', async () => {
    const result = await getAccessibleCategoryOwnerIds({ userId: 42 });

    expect(result).toEqual([42]);
    expect(sharesFindAll).toHaveBeenCalledTimes(1);
    expect(sharesFindAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ acceptedAt: { [Op.not]: null } }),
      }),
    );
    expect(accountsFindAll).not.toHaveBeenCalled();
    expect(trackersFindAll).not.toHaveBeenCalled();
  });

  it('collects owners from shared accounts, household grantors, incoming trackers, and outgoing tracker recipients', async () => {
    sharesFindAll.mockResolvedValue([
      { resourceType: RESOURCE_TYPES.account, resourceId: 'acc-1', ownerUserId: 10, sharedWithUserId: 42 },
      { resourceType: RESOURCE_TYPES.household, resourceId: '20', ownerUserId: 20, sharedWithUserId: 42 },
      { resourceType: RESOURCE_TYPES.tracker, resourceId: 'trk-1', ownerUserId: 30, sharedWithUserId: 42 },
      { resourceType: RESOURCE_TYPES.tracker, resourceId: 'trk-2', ownerUserId: 42, sharedWithUserId: 50 },
    ]);
    accountsFindAll.mockResolvedValue([{ userId: 10 }, { userId: 20 }]);
    trackersFindAll.mockResolvedValue([{ userId: 30 }]);

    const result = await getAccessibleCategoryOwnerIds({ userId: 42 });

    expect(result.toSorted((a, b) => a - b)).toEqual([10, 20, 30, 42, 50]);
    expect(sharesFindAll).toHaveBeenCalledTimes(1);
    expect(accountsFindAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { [Op.or]: [{ id: { [Op.in]: ['acc-1'] } }, { userId: { [Op.in]: [20] } }] },
        raw: true,
      }),
    );
    expect(trackersFindAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { [Op.in]: ['trk-1'] } },
        raw: true,
      }),
    );
  });

  it('does not query Accounts or Trackers for outgoing tracker shares or invalid household resourceIds', async () => {
    sharesFindAll.mockResolvedValue([
      { resourceType: RESOURCE_TYPES.tracker, resourceId: 'trk-owned', ownerUserId: 42, sharedWithUserId: 50 },
      { resourceType: RESOURCE_TYPES.household, resourceId: 'bad-id', ownerUserId: 99, sharedWithUserId: 42 },
    ]);

    const result = await getAccessibleCategoryOwnerIds({ userId: 42 });

    expect(result.toSorted((a, b) => a - b)).toEqual([42, 50]);
    expect(accountsFindAll).not.toHaveBeenCalled();
    expect(trackersFindAll).not.toHaveBeenCalled();
    expect(loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Household share row has non-numeric resourceId' }),
      expect.objectContaining({ code: 'SHARED_HOUSEHOLD_INVALID_RESOURCE_ID', userId: 42, resourceId: 'bad-id' }),
    );
  });

  it('uses a single predicate without Op.or when only account shares exist', async () => {
    sharesFindAll.mockResolvedValue([
      { resourceType: RESOURCE_TYPES.account, resourceId: 'acc-only', ownerUserId: 10, sharedWithUserId: 42 },
    ]);
    accountsFindAll.mockResolvedValue([{ userId: 10 }]);

    const result = await getAccessibleCategoryOwnerIds({ userId: 42 });

    expect(result.toSorted((a, b) => a - b)).toEqual([10, 42]);
    expect(accountsFindAll).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { [Op.in]: ['acc-only'] } } }));
    expect(trackersFindAll).not.toHaveBeenCalled();
  });
});
