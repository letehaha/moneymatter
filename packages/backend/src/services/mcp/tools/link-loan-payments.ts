import { recordId } from '@common/lib/zod/custom-types';
import { getLoanView } from '@services/loans/get-loan-views.service';
import { linkLoanPayments } from '@services/loans/link-loan-payments.service';
import { linkLoanPaymentsBodySchema } from '@services/loans/zod-schemas';

import { defineTool } from '../define-tool';
import { presentLoan } from './loan-output';

const shape = linkLoanPaymentsBodySchema.shape;

export const linkLoanPaymentsTool = defineTool({
  name: 'link_loan_payments',
  toolset: 'loans-vehicles',
  access: 'write',
  description:
    'Record existing expense transactions as payments on a loan. Each becomes a transfer to the loan account, which lowers the outstanding balance by its full amount, or only by its principal when principals or interests set one; a payment in the loan currency takes the countPrincipalAsSpending setting of the loan; unlink_loan_payment undoes one. Transactions split between categories are refused, since a transfer cannot keep splits. Payments that would pay off more than is owed are refused unless confirmOverpay is true. Returns { loan, linkedCount }.',
  input: {
    loanId: recordId().describe('ID of the loan the transactions pay (from get_loans)'),
    transactionIds: shape.transactionIds.describe(
      'IDs of the expense transactions that were payments on the loan, 1 to 500, no duplicates (from search_transactions)',
    ),
    confirmOverpay: shape.confirmOverpay.describe(
      'Default false: payments that would push the loan past what is owed are refused. true accepts it',
    ),
    principals: shape.principals.describe(
      'Optional map of transaction ID to the principal part of that payment, as a decimal of 0 (interest-only) or more and at most the transaction amount. Only the principal lowers the loan balance; the rest (interest, escrow) stays an expense. Only for transactions in the loan currency; every key must be in transactionIds',
    ),
    interests: shape.interests.describe(
      'Optional map of transaction ID to the interest part of that payment, a decimal of 0 or more. Without a principal, the principal is the amount minus the interest; principal plus interest must not exceed the amount. Only for transactions in the loan currency; every key must be in transactionIds',
    ),
  },
  run: async ({ userId, args }) => {
    const { linkedCount } = await linkLoanPayments({
      userId,
      accountId: args.loanId,
      transactionIds: args.transactionIds,
      confirmOverpay: args.confirmOverpay,
      principals: args.principals,
      interests: args.interests,
    });

    const loan = await getLoanView({ userId, accountId: args.loanId });
    return { loan: presentLoan({ loan }), linkedCount };
  },
});
