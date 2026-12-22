import { RESOURCE_TYPES } from '@bt/shared/types';
import Accounts from '@models/accounts.model';
import ResourceShares from '@models/resource-shares.model';
import { Op } from 'sequelize';

import { parseHouseholdGrantorId } from '../sharing-utils';

type AccountAccessShareType = typeof RESOURCE_TYPES.account | typeof RESOURCE_TYPES.household;

/**
 * Returns the union of account ids the user has read access to:
 *   - their owned accounts
 *   - accounts shared with them via an accepted per-resource `ResourceShares` row
 *   - every account owned by a user who has granted them an accepted household
 *     `ResourceShares` row
 *
 * Used by the public transactions read-path to scope visibility (creator-id is no longer
 * the right filter once an account can have multiple users contributing transactions).
 *
 * Returns deduplicated, sorted ascending so callers can rely on a stable order if they
 * cache or compare the array.
 */
export const getAccessibleAccountIdsForUser = async ({ userId }: { userId: number }): Promise<string[]> => {
  const [ownedRows, shareRows] = await Promise.all([
    Accounts.findAll({
      where: { userId },
      attributes: ['id'],
      raw: true,
    }) as unknown as Promise<{ id: string }[]>,
    ResourceShares.findAll({
      where: {
        sharedWithUserId: userId,
        resourceType: { [Op.in]: [RESOURCE_TYPES.account, RESOURCE_TYPES.household] },
        acceptedAt: { [Op.not]: null },
      },
      attributes: ['resourceType', 'resourceId'],
      raw: true,
    }) as unknown as Promise<{ resourceType: AccountAccessShareType; resourceId: string }[]>,
  ]);

  const ids = new Set<string>();
  for (const row of ownedRows) ids.add(row.id);

  const grantorUserIds: number[] = [];
  for (const row of shareRows) {
    if (row.resourceType === RESOURCE_TYPES.account) {
      if (row.resourceId) ids.add(row.resourceId);
    } else if (row.resourceType === RESOURCE_TYPES.household) {
      const numeric = parseHouseholdGrantorId({ userId, resourceId: row.resourceId });
      if (numeric !== null) grantorUserIds.push(numeric);
    }
  }
  if (grantorUserIds.length) {
    const grantorAccounts = (await Accounts.findAll({
      where: { userId: { [Op.in]: grantorUserIds } },
      attributes: ['id'],
      raw: true,
    })) as unknown as { id: string }[];
    for (const row of grantorAccounts) ids.add(row.id);
  }

  return Array.from(ids).toSorted();
};
