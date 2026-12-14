import { recordId } from '@common/lib/zod/custom-types';
import { acceptCandidateBodySchema } from '@controllers/subscriptions/shared-schemas';
import { resolveCandidate } from '@services/subscriptions/resolve-candidate';

import { defineTool } from '../define-tool';

export const acceptRecurringPaymentCandidateTool = defineTool({
  name: 'accept_recurring_payment_candidate',
  toolset: 'subscriptions',
  access: 'write',
  description:
    'Accept a pending recurring payment candidate. With subscriptionId, its sample transactions that still exist are linked to that recurring payment; without it, the candidate is only marked accepted (create the recurring payment with create_recurring_payment). Only pending candidates can be accepted. Returns { id, status }.',
  input: {
    candidateId: recordId().describe(
      'ID of the pending recurring payment candidate (from list_recurring_payment_candidates)',
    ),
    subscriptionId: acceptCandidateBodySchema.shape.subscriptionId.describe(
      'ID of an existing recurring payment to attach the candidate to: the candidate’s sample transactions that still exist and are not linked yet get linked to it. Omit to just mark the candidate accepted',
    ),
  },
  run: ({ userId, args }) =>
    resolveCandidate({
      userId,
      candidateId: args.candidateId,
      subscriptionId: args.subscriptionId,
    }),
});
