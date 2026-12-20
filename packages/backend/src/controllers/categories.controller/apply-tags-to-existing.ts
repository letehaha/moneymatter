import { recordId } from '@common/lib/zod/custom-types';
import { createController } from '@controllers/helpers/controller-factory';
import { applyCategoryTagsToExisting } from '@services/categories/apply-tags-to-existing';
import { z } from 'zod';

const schema = z.object({
  params: z.object({
    id: recordId(),
  }),
});

export default createController(schema, async ({ user, params }) => {
  const data = await applyCategoryTagsToExisting({ userId: user.id, categoryId: params.id });

  return { data };
});
