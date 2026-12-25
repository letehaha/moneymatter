import { CUSTOM_SECURITY_LIMITS, CUSTOM_SECURITY_TYPES, type CreateCustomSecurityBody } from '@bt/shared/types';
import { dateBound, isoCurrencyCode } from '@common/lib/zod/custom-types';
import { latestDateString } from '@common/utils/date';
import { describedLogoFields, logoImageSchema, refineLogoFieldsOnCreate } from '@controllers/common/logo-fields.schema';
import { z } from 'zod';

// Strict, so a price sent with a currency of its own is refused, not saved as if in the security's currency.
const priceSchema = z.strictObject({
  date: dateBound()
    .refine((date) => date >= CUSTOM_SECURITY_LIMITS.minPriceDate, {
      message: `Date must be on or after ${CUSTOM_SECURITY_LIMITS.minPriceDate}`,
    })
    .refine((date) => date <= latestDateString({ date: new Date() }), { message: 'Date must not be in the future' })
    .describe('Day of the price, YYYY-MM-DD, not in the future'),
  price: z
    .number()
    .max(CUSTOM_SECURITY_LIMITS.maxPrice)
    .refine((price) => price === 0 || price >= CUSTOM_SECURITY_LIMITS.minPositivePrice, {
      message: `Price must be 0 or at least ${CUSTOM_SECURITY_LIMITS.minPositivePrice}`,
    })
    .describe("Price of one unit in the security's currency"),
});

export const customSecurityFields = {
  symbol: z
    .string()
    .trim()
    .min(1)
    .max(CUSTOM_SECURITY_LIMITS.symbolMaxLength)
    .toUpperCase()
    .describe("Ticker, stored in upper case. Unique among the user's custom investments; may equal a listed one"),
  name: z.string().trim().min(1).max(CUSTOM_SECURITY_LIMITS.nameMaxLength).describe('Name of the investment'),
  securityType: z
    .enum(CUSTOM_SECURITY_TYPES)
    .describe('Kind of instrument. Use crypto only for coins: such a holding may go below zero'),
  exchangeName: z
    .string()
    .trim()
    .min(1)
    .max(CUSTOM_SECURITY_LIMITS.exchangeNameMaxLength)
    .nullable()
    .optional()
    .describe('Exchange, broker or platform it is held through'),
  ...describedLogoFields,
};

/** Without the `logoImage` upload, which only REST takes. */
export const createCustomSecurityFields = {
  ...customSecurityFields,
  currencyCode: isoCurrencyCode().describe('ISO 4217 currency of its prices and trades. Cannot be changed later'),
  price: priceSchema.optional().describe('First price. Until there is one, holdings are valued at cost'),
};

export const createCustomSecurityBodySchema = z
  .object({ ...createCustomSecurityFields, logoImage: logoImageSchema })
  .strict()
  .superRefine((data, ctx) => refineLogoFieldsOnCreate({ data, ctx })) satisfies z.ZodType<CreateCustomSecurityBody>;

export const customSecurityPricesSchema = z
  .array(priceSchema)
  .min(1)
  .max(CUSTOM_SECURITY_LIMITS.maxPricesPerRequest)
  .refine((prices) => new Set(prices.map(({ date }) => date)).size === prices.length, {
    message: 'Each date can appear once',
  });
