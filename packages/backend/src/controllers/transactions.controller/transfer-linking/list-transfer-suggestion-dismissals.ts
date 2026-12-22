import type { TransferSuggestionDismissal } from '@bt/shared/types';
import { createController } from '@controllers/helpers/controller-factory';
import { serializeTransaction, TransactionApiResponse } from '@root/serializers/transactions.serializer';
import { listTransferSuggestionDismissals } from '@services/transactions/transactions-linking/list-transfer-suggestion-dismissals.service';
import { listDismissalsQuerySchema } from '@services/transactions/transactions-linking/recommendation-schemas';
import { z } from 'zod';

interface DismissalResponseItem extends Pick<TransferSuggestionDismissal, 'confidence' | 'dismissedAt'> {
  expense: TransactionApiResponse;
  income: TransactionApiResponse;
}

const schema = z.object({
  query: listDismissalsQuerySchema,
});

export default createController(schema, async ({ user, query }) => {
  const { total, items } = await listTransferSuggestionDismissals({ userId: user.id, ...query });

  return {
    data: {
      total,
      items: items.map(
        (item): DismissalResponseItem => ({
          expense: serializeTransaction(item.expense),
          income: serializeTransaction(item.income),
          confidence: item.confidence,
          dismissedAt: item.dismissedAt.toISOString(),
        }),
      ),
    },
  };
});
