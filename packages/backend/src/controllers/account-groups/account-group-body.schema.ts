import { recordId } from '@common/lib/zod/custom-types';
import {
  logoFieldsShape,
  logoImageSchema,
  refineLogoFields,
  refineLogoFieldsOnCreate,
} from '@controllers/common/logo-fields.schema';
import { z } from 'zod';

/**
 * The account group write bodies of the REST controllers.
 */

const createAccountGroupBodyFields = {
  name: z.string().min(1),
  parentGroupId: recordId().nullable().optional(),
  // Absent key → column stays null; a brand domain, monogram letters, icon and image evict each other.
  ...logoFieldsShape,
  logoImage: logoImageSchema,
};

export const createAccountGroupBodySchema = z
  .object(createAccountGroupBodyFields)
  .strict()
  .superRefine((data, ctx) => refineLogoFieldsOnCreate({ data, ctx }));

const updateAccountGroupBodyFields = {
  name: z.string().min(1).optional(),
  parentGroupId: recordId().nullable().optional(),
  // Absent key → no change; a present key is written as given (null clears it), and a brand
  // domain, monogram letters, icon and image evict each other.
  ...logoFieldsShape,
  logoImage: logoImageSchema,
};

export const updateAccountGroupBodySchema = z
  .object(updateAccountGroupBodyFields)
  .strict()
  .superRefine((data, ctx) => refineLogoFields({ data, ctx }));
