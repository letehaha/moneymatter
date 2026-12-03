import { ACCOUNT_CATEGORIES, ACCOUNT_STATUSES, ACCOUNT_TYPES, PAYMENT_TYPES } from '@bt/shared/types';
import { currencyCode, dateBound, externalUrl } from '@common/lib/zod/custom-types';
import { Money } from '@common/types/money';
import {
  logoFieldsShape,
  logoImageSchema,
  refineLogoFields,
  refineLogoFieldsOnCreate,
} from '@controllers/common/logo-fields.schema';
import { z } from 'zod';

/**
 * The account write bodies, shared by the REST controller and the MCP account tools so the two
 * paths accept the same input apart from the `logoImage` upload, which only REST takes. The MCP
 * tools expose the `*Fields` objects as their `inputSchema` and run the full schema in the
 * handler, which adds the logo refinement.
 */

// Asset accounts only; `null` clears a field.
const purchaseFieldsShape = {
  purchasePrice: z.number().min(0).nullish(),
  otherPurchaseCosts: z.number().min(0).nullish(),
  purchaseDate: dateBound().nullish(),
};

const toMoney = (value: number | null | undefined) => (value == null ? value : Money.fromDecimal(value));

export const purchaseFieldsToMoney = ({
  purchasePrice,
  otherPurchaseCosts,
  purchaseDate,
}: {
  purchasePrice?: number | null;
  otherPurchaseCosts?: number | null;
  purchaseDate?: string | null;
}) => ({ purchasePrice: toMoney(purchasePrice), otherPurchaseCosts: toMoney(otherPurchaseCosts), purchaseDate });

// `type` is not part of the MCP tool: a tool-created account is always a manual system account.
export const createAccountBodyFields = {
  accountCategory: z.enum(ACCOUNT_CATEGORIES).default(ACCOUNT_CATEGORIES.general),
  defaultPaymentType: z.enum(PAYMENT_TYPES).nullable().optional(),
  currencyCode: currencyCode(),
  name: z.string().trim().min(1),
  // Amount fields are decimals; callers convert them with `Money.fromDecimal`.
  initialBalance: z.number().optional().default(0),
  // yyyy-MM-dd the opening value of a value-tracked account is valued at; defaults to today.
  valueAsOf: dateBound().optional(),
  creditLimit: z.number().min(0).optional().default(0),
  externalUrl: externalUrl().nullish(),
  ...purchaseFieldsShape,
  // Absent key → column stays null; a brand domain and monogram letters evict each other.
  ...logoFieldsShape,
};

export const createAccountBodySchema = z
  .object({
    ...createAccountBodyFields,
    type: z.enum(ACCOUNT_TYPES).default(ACCOUNT_TYPES.system),
    logoImage: logoImageSchema,
  })
  .superRefine((data, ctx) => refineLogoFieldsOnCreate({ data, ctx }));

// `status` is not part of the MCP tool: archiving has its own tool with its side effects.
export const updateAccountBodyFields = {
  accountCategory: z.enum(ACCOUNT_CATEGORIES).optional(),
  defaultPaymentType: z.enum(PAYMENT_TYPES).nullable().optional(),
  name: z.string().trim().min(1).optional(),
  creditLimit: z.number().min(0).optional(),
  excludeFromStats: z.boolean().optional(),
  currentBalance: z.number().optional(),
  initialBalance: z.number().optional(),
  externalUrl: externalUrl().nullish(),
  ...purchaseFieldsShape,
  // Absent key → no change; a present key is written as given (null clears it), and a brand
  // domain and monogram letters evict each other.
  ...logoFieldsShape,
};

export const updateAccountBodySchema = z
  .object({
    ...updateAccountBodyFields,
    status: z.enum(ACCOUNT_STATUSES).optional(),
    logoImage: logoImageSchema,
  })
  .superRefine((data, ctx) => refineLogoFields({ data, ctx }));
