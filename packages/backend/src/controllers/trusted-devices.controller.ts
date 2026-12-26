import type { TrustedDevicesInfo } from '@bt/shared/types';
import { createController } from '@controllers/helpers/controller-factory';
import { countTrustedDevices, forgetTrustedDevices } from '@services/user/trusted-devices.service';
import { z } from 'zod';

export const countTrustedDevicesController = createController(z.object({}), async ({ user }) => {
  const data: TrustedDevicesInfo = { count: await countTrustedDevices({ authUserId: user.authUserId }) };
  return { data };
});

export const forgetTrustedDevicesController = createController(z.object({}), async ({ user }) => {
  await forgetTrustedDevices({ authUserId: user.authUserId });
});
