import { createLoan } from '@services/loans/create-loan.service';
import { toLoanView } from '@services/loans/get-loan-views.service';
import { createLoanBodyFields, createLoanBodySchema } from '@services/loans/zod-schemas';

import { defineTool } from '../define-tool';
import { presentLoan } from './loan-output';

export const createLoanTool = defineTool({
  name: 'create_loan',
  toolset: 'loans-vehicles',
  access: 'write',
  description:
    'Create a loan: a liability account with the loan terms. initialBalance is what is still owed today and originalPrincipal what was lent, both as positive decimals in the loan currency. loanType is mortgage, auto, student or personal. Optional: termMonths, minPayment, plannedPayment, fixedPrincipal, paymentDayOfMonth (1-31), lenderName, accountNumber, securedByAccountId (the asset or vehicle account the loan paid for), countPrincipalAsSpending, paymentTagIds, defaultCategoryId. Returns the loan with its payoff projection.',
  input: {
    ...createLoanBodyFields,
    name: createLoanBodyFields.name.describe('Loan name'),
    currencyCode: createLoanBodyFields.currencyCode.describe('ISO currency code of the loan (e.g. "USD")'),
    initialBalance: createLoanBodyFields.initialBalance.describe(
      'Amount still owed today, as a positive decimal in the loan currency (not negative: the loan balance itself is stored as debt)',
    ),
    originalPrincipal: createLoanBodyFields.originalPrincipal.describe(
      'Amount the lender originally lent, as a positive decimal. It stays fixed and is the base of the payoff projection',
    ),
    interestRate: createLoanBodyFields.interestRate.describe('Annual interest rate in percent, e.g. 6.5'),
    startDate: createLoanBodyFields.startDate.describe('Date the loan started, YYYY-MM-DD, not in the future'),
    minPayment: createLoanBodyFields.minPayment.describe('Minimum monthly payment, a decimal'),
    plannedPayment: createLoanBodyFields.plannedPayment.describe(
      'Monthly payment the user plans to make, principal and interest only (without property tax, insurance or fees the lender collects with it), a decimal. Without it or fixedPrincipal there is no payoff date in the projection',
    ),
    fixedPrincipal: createLoanBodyFields.fixedPrincipal.describe(
      'Straight-line amortization: the same principal repaid every month (interest comes on top), a decimal. When set, the projection uses it instead of plannedPayment; 0 means not set',
    ),
    securedByAccountId: createLoanBodyFields.securedByAccountId.describe(
      "Account ID of the asset or vehicle that secures the loan; one of the user's own asset or vehicle accounts",
    ),
    countPrincipalAsSpending: createLoanBodyFields.countPrincipalAsSpending.describe(
      'Default for payments in the loan currency: false counts only the interest and fees part of a payment as spending, true (the default) the whole payment',
    ),
    paymentTagIds: createLoanBodyFields.paymentTagIds.describe('Tag IDs added to each new payment on this loan'),
    defaultCategoryId: createLoanBodyFields.defaultCategoryId.describe(
      "Category ID new payments to this loan get when saved without one; without it they get the user's default category",
    ),
  },
  validate: ({ args }) => createLoanBodySchema.parse(args),
  run: async ({ userId, args }) => {
    const loanDetails = await createLoan({ userId, ...args });

    // A just-created loan can't have payments yet.
    const loan = await toLoanView({ userId, loanDetails, isNew: true });
    return presentLoan({ loan });
  },
});
