import type { TrackSecurityBody } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { SecuritySearchResultSchema } from '@controllers/investments/holdings/schemas';
import {
  listTrackedSecurities,
  trackSecurity,
  untrackSecurity,
} from '@services/investments/tracked-securities/tracked-securities.service';
import { z } from 'zod';

export const listTrackedSecuritiesController = createController(z.object({}), async ({ user }) => ({
  data: await listTrackedSecurities({ userId: user.id }),
}));

export const trackSecurityController = createController(
  z.object({
    body: z.union([
      z.strictObject({ securityId: recordId() }),
      z.strictObject({ searchResult: SecuritySearchResultSchema }),
    ]) satisfies z.ZodType<TrackSecurityBody>,
  }),
  async ({ user, body }) => ({
    data: await trackSecurity({ userId: user.id, ...body }),
    statusCode: 201,
  }),
);

export const untrackSecurityController = createController(
  z.object({ params: z.object({ securityId: recordId() }) }),
  async ({ user, params }) => {
    await untrackSecurity({ userId: user.id, securityId: params.securityId });
  },
);
