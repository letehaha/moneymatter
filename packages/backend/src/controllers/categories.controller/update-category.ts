import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import * as categoriesService from '@services/categories/edit-category';
import { z } from 'zod';

import { updateCategoryBodySchema } from './shared-schemas';

const schema = z.object({
  body: updateCategoryBodySchema,
  params: z.object({
    id: recordId(),
  }),
});

export default createController(schema, async ({ user, params, body }) => {
  const { id: userId } = user;
  const { id: categoryId } = params;

  const data = await categoriesService.editCategory({ userId, categoryId, ...body });

  return { data };
});
