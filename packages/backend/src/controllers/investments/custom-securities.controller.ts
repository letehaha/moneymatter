import {
  CUSTOM_SECURITY_LIMITS,
  CUSTOM_SECURITY_TYPES,
  type CreateCustomSecurityBody,
  type UpdateCustomSecurityBody,
} from '@bt/shared/types';
import { dateBound, isoCurrencyCode, recordId } from '@common/lib/zod/custom-types';
import { latestDateString } from '@common/utils/date';
import {
  logoFieldsShape,
  logoImageSchema,
  refineLogoFields,
  refineLogoFieldsOnCreate,
} from '@controllers/common/logo-fields.schema';
import { createController } from '@controllers/helpers/controller-factory';
import * as customSecurities from '@services/investments/custom-securities/custom-securities.service';
import * as customSecurityPrices from '@services/investments/custom-securities/custom-security-prices.service';
import { z } from 'zod';

const params = z.object({ id: recordId() });

const priceSchema = z.object({
  date: dateBound()
    .refine((date) => date >= CUSTOM_SECURITY_LIMITS.minPriceDate, {
      message: `Date must be on or after ${CUSTOM_SECURITY_LIMITS.minPriceDate}`,
    })
    .refine((date) => date <= latestDateString({ date: new Date() }), { message: 'Date must not be in the future' }),
  price: z
    .number()
    .max(CUSTOM_SECURITY_LIMITS.maxPrice)
    .refine((price) => price === 0 || price >= CUSTOM_SECURITY_LIMITS.minPositivePrice, {
      message: `Price must be 0 or at least ${CUSTOM_SECURITY_LIMITS.minPositivePrice}`,
    }),
});

const fields = {
  symbol: z.string().trim().min(1).max(CUSTOM_SECURITY_LIMITS.symbolMaxLength).toUpperCase(),
  name: z.string().trim().min(1).max(CUSTOM_SECURITY_LIMITS.nameMaxLength),
  securityType: z.enum(CUSTOM_SECURITY_TYPES),
  exchangeName: z.string().trim().min(1).max(CUSTOM_SECURITY_LIMITS.exchangeNameMaxLength).nullable().optional(),
  ...logoFieldsShape,
  logoImage: logoImageSchema,
};

export const listCustomSecuritiesController = createController(z.object({}), async ({ user }) => ({
  data: await customSecurities.listCustomSecurities({ userId: user.id }),
}));

export const getCustomSecurityController = createController(z.object({ params }), async ({ user, params: { id } }) => ({
  data: await customSecurities.getCustomSecurity({ userId: user.id, id }),
}));

export const createCustomSecurityController = createController(
  z.object({
    body: z
      .object({
        ...fields,
        currencyCode: isoCurrencyCode(),
        price: priceSchema.optional(),
      })
      .strict()
      .superRefine((data, ctx) =>
        refineLogoFieldsOnCreate({ data, ctx }),
      ) satisfies z.ZodType<CreateCustomSecurityBody>,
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
      .object(fields)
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
    body: z.object({
      prices: z
        .array(priceSchema)
        .min(1)
        .max(CUSTOM_SECURITY_LIMITS.maxPricesPerRequest)
        .refine((prices) => new Set(prices.map(({ date }) => date)).size === prices.length, {
          message: 'Each date can appear once',
        }),
    }),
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
