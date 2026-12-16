import { withTransaction } from '@services/common/with-transaction';
import { deleteLogoImage } from '@services/logo-images/logo-images.service';

import { findSubscriptionOrThrow } from './helpers';

export const deleteSubscription = withTransaction(async ({ id, userId }: { id: string; userId: number }) => {
  const subscription = await findSubscriptionOrThrow({ id, userId });

  await deleteLogoImage({ id: subscription.logoImageId });
  await subscription.destroy();

  return { success: true };
});
