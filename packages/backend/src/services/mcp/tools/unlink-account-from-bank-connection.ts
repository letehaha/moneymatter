import { LINK_RESIDUAL_TARGETS } from '@bt/shared/types';
import { recordId } from '@common/lib/zod/custom-types';
import { unlinkAccountFromBankConnection } from '@services/accounts.service';
import { z } from 'zod';

import { defineTool } from '../define-tool';
import { presentAccount } from './account-output';

export const unlinkAccountFromBankConnectionTool = defineTool({
  name: 'unlink_account_from_bank_connection',
  toolset: 'imports',
  access: 'write',
  description:
    'Disconnect a bank-connected account from its bank. The account becomes a manual account and keeps its whole transaction history and its current balance, but stops syncing; the bank-side ids are kept only as history. Transactions the user added by hand while the bank was connected did not move the balance, so the gap they leave is corrected: with one balance adjustment transaction dated now, or by changing the initial balance (which shifts every past balance). Refused for an account that is not linked, and while an import is still running.',
  input: {
    accountId: recordId().describe('ID of the bank-connected account to unlink.'),
    residualTarget: z
      .enum(LINK_RESIDUAL_TARGETS)
      .optional()
      .describe(
        "How to correct the gap: 'adjustment' adds one balance adjustment transaction, 'opening-balance' changes the initial balance. Omit it to let the server pick the one that fits the account.",
      ),
  },
  run: async ({ userId, args }) => {
    const account = await unlinkAccountFromBankConnection({
      accountId: args.accountId,
      userId,
      residualTarget: args.residualTarget,
    });

    return presentAccount({ account });
  },
});
