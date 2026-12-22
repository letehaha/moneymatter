import { type Entitlements, type Feature } from '@bt/shared/types';
import { withTransaction } from '@services/common/with-transaction';

import { markTrialStarted } from './feature-trial.service';
import { getEntitlementsByUserId } from './resolve-entitlements.service';

export const startFeatureTrial = withTransaction(
  async ({ userId, feature }: { userId: number; feature: Feature }): Promise<Entitlements> => {
    const entitlements = await getEntitlementsByUserId({ userId });
    if (entitlements.features.includes(feature)) return entitlements;

    await markTrialStarted({ userId, feature });

    return getEntitlementsByUserId({ userId });
  },
);
