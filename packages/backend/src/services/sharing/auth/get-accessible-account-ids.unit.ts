import { RESOURCE_TYPES } from '@bt/shared/types';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Op } from 'sequelize';

jest.mock('@models/accounts.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@models/resource-shares.model', () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock('@js/utils/logger', () => ({ __esModule: true, logger: { error: jest.fn() } }));

/* eslint-disable import/first */
import { logger } from '@js/utils/logger';
import Accounts from '@models/accounts.model';
import ResourceShares from '@models/resource-shares.model';

import { getAccessibleAccountIdsForUser } from './get-accessible-account-ids.service';
/* eslint-enable import/first */

const sharesFindAll = jest.mocked(ResourceShares.findAll) as unknown as jest.Mock<
  (opts?: unknown) => Promise<unknown[]>
>;
const accountsFindAll = jest.mocked(Accounts.findAll) as unknown as jest.Mock<(opts?: unknown) => Promise<unknown[]>>;
const loggerError = jest.mocked(logger.error);

beforeEach(() => {
  jest.clearAllMocks();
  sharesFindAll.mockResolvedValue([]);
  accountsFindAll.mockResolvedValue([]);
});

describe('getAccessibleAccountIdsForUser', () => {
  it('fetches account and household shares in a single accepted-only query and deduplicates sorted ids', async () => {
    accountsFindAll
      .mockResolvedValueOnce([{ id: 'acc-own-b' }, { id: 'acc-own-a' }])
      .mockResolvedValueOnce([{ id: 'acc-hh-1' }, { id: 'acc-shared-1' }]);
    sharesFindAll.mockResolvedValue([
      { resourceType: RESOURCE_TYPES.account, resourceId: 'acc-shared-1' },
      { resourceType: RESOURCE_TYPES.household, resourceId: '99' },
    ]);

    const result = await getAccessibleAccountIdsForUser({ userId: 7 });

    expect(sharesFindAll).toHaveBeenCalledTimes(1);
    expect(sharesFindAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          sharedWithUserId: 7,
          resourceType: { [Op.in]: [RESOURCE_TYPES.account, RESOURCE_TYPES.household] },
          acceptedAt: { [Op.not]: null },
        },
      }),
    );
    expect(accountsFindAll).toHaveBeenCalledTimes(2);
    expect(accountsFindAll).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ where: { userId: { [Op.in]: [99] } } }),
    );
    expect(result).toEqual(['acc-hh-1', 'acc-own-a', 'acc-own-b', 'acc-shared-1']);
  });

  it('skips the grantor Accounts query for account-only or invalid household shares and logs invalid ids', async () => {
    accountsFindAll.mockResolvedValueOnce([{ id: 'acc-own-1' }]);
    sharesFindAll.mockResolvedValue([
      { resourceType: RESOURCE_TYPES.account, resourceId: 'acc-shared-1' },
      { resourceType: RESOURCE_TYPES.household, resourceId: 'not-a-user-id' },
    ]);

    const result = await getAccessibleAccountIdsForUser({ userId: 7 });

    expect(accountsFindAll).toHaveBeenCalledTimes(1);
    expect(loggerError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Household share row has non-numeric resourceId' }),
      expect.objectContaining({ code: 'SHARED_HOUSEHOLD_INVALID_RESOURCE_ID', userId: 7, resourceId: 'not-a-user-id' }),
    );
    expect(result).toEqual(['acc-own-1', 'acc-shared-1']);
  });
});
