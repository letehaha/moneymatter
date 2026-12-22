import { createController } from '@controllers/helpers/controller-factory';
import { dismissBodySchema } from '@services/transactions/transactions-linking/recommendation-schemas';
import { restoreTransferSuggestion } from '@services/transactions/transactions-linking/restore-transfer-suggestion.service';
import { z } from 'zod';

const schema = z.object({
  body: dismissBodySchema,
});

export default createController(schema, async ({ user, body }) => {
  await restoreTransferSuggestion({ userId: user.id, ...body });

  return { statusCode: 204 };
});
