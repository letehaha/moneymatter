import { recordId } from '@common/lib/zod/custom-types';
import { toLoanView } from '@services/loans/get-loan-views.service';
import { updateLoan } from '@services/loans/update-loan.service';
import { updateLoanBodyFields, updateLoanBodySchema } from '@services/loans/zod-schemas';

import { defineTool } from '../define-tool';
import { presentLoan } from './loan-output';

export const updateLoanTool = defineTool({
  name: 'update_loan',
  toolset: 'loans-vehicles',
  access: 'write',
  description:
    'Update a loan. Only the fields you send change; at least one is required. Editable: name, currentBalance (the amount still owed, positive) with currentBalanceAsOf, interestRate, termMonths, startDate, minPayment, plannedPayment, fixedPrincipal, paymentDayOfMonth, lenderName, accountNumber, securedByAccountId, countPrincipalAsSpending (with applyToExistingPayments to rewrite past payments), paymentTagIds, defaultCategoryId (with recategorizePastPayments to move past payments). Send null to clear termMonths, minPayment, plannedPayment, fixedPrincipal, paymentDayOfMonth, lenderName, accountNumber, securedByAccountId or defaultCategoryId. The currency, type and original principal cannot be changed. Returns the loan with its projection.',
  input: {
    loanId: recordId().describe('ID of the loan to update (from get_loans)'),
    ...updateLoanBodyFields,
    currentBalance: updateLoanBodyFields.currentBalance.describe(
      'Correct the amount still owed, as a positive decimal in the loan currency. Recorded as a balance correction in the timeline',
    ),
    currentBalanceAsOf: updateLoanBodyFields.currentBalanceAsOf.describe(
      'Date (YYYY-MM-DD, not in the future) the currentBalance was true on; payments dated on or after it count on top. Requires currentBalance',
    ),
    interestRate: updateLoanBodyFields.interestRate.describe(
      'Annual interest rate in percent. A change is added to the timeline',
    ),
    termMonths: updateLoanBodyFields.termMonths.describe('Term in months; null clears it'),
    minPayment: updateLoanBodyFields.minPayment.describe('Minimum monthly payment; null clears it'),
    plannedPayment: updateLoanBodyFields.plannedPayment.describe(
      'Planned monthly payment, principal and interest only; null clears it. A change is added to the timeline',
    ),
    fixedPrincipal: updateLoanBodyFields.fixedPrincipal.describe(
      'Straight-line amortization: the same principal repaid every month (interest comes on top). When set, the projection uses it instead of plannedPayment; null or 0 clears it',
    ),
    securedByAccountId: updateLoanBodyFields.securedByAccountId.describe(
      'Account ID of the asset or vehicle that secures the loan; null removes the link',
    ),
    countPrincipalAsSpending: updateLoanBodyFields.countPrincipalAsSpending.describe(
      'Default for new payments in the loan currency: false counts only the interest and fees part of a payment as spending, true the whole payment',
    ),
    paymentTagIds: updateLoanBodyFields.paymentTagIds.describe(
      'Tag IDs added to each new payment on this loan; replaces the list, [] clears it. Past payments keep their tags',
    ),
    applyToExistingPayments: updateLoanBodyFields.applyToExistingPayments.describe(
      "true writes the loan's countPrincipalAsSpending onto every payment already made in the loan currency (sameCurrencyPaymentsCount of them)",
    ),
    defaultCategoryId: updateLoanBodyFields.defaultCategoryId.describe(
      "Category ID new payments to this loan get when saved without one; null falls back to the user's default category",
    ),
    recategorizePastPayments: updateLoanBodyFields.recategorizePastPayments.describe(
      'true moves the past payments in the old default category to the new one, planned and trashed ones included; defaultCategoryPaymentsCount counts only the confirmed ones. Payments with another category stay. Requires defaultCategoryId',
    ),
  },
  validate: ({ args }) => {
    const { loanId, ...body } = args;
    return { loanId, ...updateLoanBodySchema.parse(body) };
  },
  run: async ({ userId, args: { loanId, ...body } }) => {
    const loanDetails = await updateLoan({ userId, accountId: loanId, ...body });

    const loan = await toLoanView({ userId, loanDetails });
    return presentLoan({ loan });
  },
});
