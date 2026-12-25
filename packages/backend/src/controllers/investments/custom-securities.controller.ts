import type { UpdateCustomSecurityBody } from '@bt/shared/types';
import { dateBound, recordId } from '@common/lib/zod/custom-types';
import { logoImageSchema, refineLogoFields } from '@controllers/common/logo-fields.schema';
import { createController } from '@controllers/helpers/controller-factory';
import * as customSecurities from '@services/investments/custom-securities/custom-securities.service';
import * as customSecurityPrices from '@services/investments/custom-securities/custom-security-prices.service';
import { z } from 'zod';

import {
  createCustomSecurityBodySchema,
  customSecurityFields,
  customSecurityPricesSchema,
} from './custom-securities.schemas';

const params = z.object({ id: recordId() });

export const listCustomSecuritiesController = createController(z.object({}), async ({ user }) => ({
  data: await customSecurities.listCustomSecurities({ userId: user.id }),
}));

export const getCustomSecurityController = createController(z.object({ params }), async ({ user, params: { id } }) => ({
  data: await customSecurities.getCustomSecurity({ userId: user.id, id }),
}));

export const createCustomSecurityController = createController(
  z.object({
    body: createCustomSecurityBodySchema,
  }),
  async ({ user, body }) => ({
    data: await customSecurities.createCustomSecurity({ userId: user.id, ...body }),
    statusCode: 201,
  }),
);

export const updateCustomSecurityController = createController(
  z.object({
    params,
    body: z
      .object({ ...customSecurityFields, logoImage: logoImageSchema })
      .partial()
      .strict()
      .superRefine((data, ctx) => refineLogoFields({ data, ctx })) satisfies z.ZodType<UpdateCustomSecurityBody>,
  }),
  async ({ user, params: { id }, body }) => ({
    data: await customSecurities.updateCustomSecurity({ userId: user.id, id, ...body }),
  }),
);

export const deleteCustomSecurityController = createController(
  z.object({ params }),
  async ({ user, params: { id } }) => {
    await customSecurities.deleteCustomSecurity({ userId: user.id, id });
  },
);

export const saveCustomSecurityPricesController = createController(
  z.object({
    params,
    body: z.object({ prices: customSecurityPricesSchema }),
  }),
  async ({ user, params: { id }, body }) => ({
    data: await customSecurityPrices.saveCustomSecurityPrices({ userId: user.id, id, prices: body.prices }),
  }),
);

export const deleteCustomSecurityPriceController = createController(
  z.object({ params: params.extend({ date: dateBound() }) }),
  async ({ user, params: { id, date } }) => ({
    data: await customSecurityPrices.deleteCustomSecurityPrice({ userId: user.id, id, date }),
  }),
);
