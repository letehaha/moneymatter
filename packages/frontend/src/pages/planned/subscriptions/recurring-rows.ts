import type { LoanApi } from '@/api/loans';
import type { SubscriptionListItem } from '@/api/subscriptions';
import { partitionLoans } from '@/common/utils/partition-loans';
import type { LoanOccurrence } from '@bt/shared/types';
import { keyBy, sumBy, uniqBy } from 'lodash-es';

/** A loan in the recurring payments list, with the list item fields that sorting and grouping read. */
export interface LoanRow extends Pick<
  SubscriptionListItem,
  'name' | 'nextDueDate' | 'expectedAmount' | 'expectedCurrencyCode' | 'categoryId'
> {
  /** The loan's account id. */
  id: string;
  loan: LoanApi;
  isActive: true;
  currentPeriod: null;
  createdAt: string;
  /** What the loan lacks for its payments to be projected. */
  missing: 'plannedPayment' | 'paymentDay' | null;
}

export type RecurringRow = SubscriptionListItem | LoanRow;

export const isLoanRow = (row: RecurringRow): row is LoanRow => 'loan' in row;

const missingField = ({
  loan: {
    loanDetails: { plannedPayment, fixedPrincipal, paymentDayOfMonth },
  },
}: {
  loan: LoanApi;
}): LoanRow['missing'] => {
  if (!plannedPayment && !fixedPrincipal) return 'plannedPayment';
  return paymentDayOfMonth === null ? 'paymentDay' : null;
};

/** Each loan's next payment; `payments` come in date order. */
export const nextLoanPayments = ({ payments }: { payments: LoanOccurrence[] }) => uniqBy(payments, 'loanId');

/** Rows for the loans still being paid, each with its next payment. */
export const buildLoanRows = ({ loans, payments }: { loans: LoanApi[]; payments: LoanOccurrence[] }): LoanRow[] => {
  const nextByLoanId = keyBy(nextLoanPayments({ payments }), 'loanId');
  return partitionLoans({ loans }).active.map((loan) => {
    const next = nextByLoanId[loan.id];
    return {
      id: loan.id,
      loan,
      name: loan.name,
      isActive: true,
      currentPeriod: null,
      nextDueDate: next?.date ?? null,
      expectedAmount: next?.amount ?? null,
      expectedCurrencyCode: next?.currencyCode ?? null,
      categoryId: next?.categoryId ?? loan.loanDetails.defaultCategoryId,
      createdAt: loan.loanDetails.createdAt,
      missing: missingField({ loan }),
    };
  });
};

/** The summary card's figures for loans alone, in the base currency. */
export const summarizeLoans = ({
  payments,
  averageMonthlyIncome,
}: {
  payments: LoanOccurrence[];
  averageMonthlyIncome: number;
}) => {
  const next = nextLoanPayments({ payments });
  const estimatedMonthlyCost = sumBy(next, 'refAmount');
  return {
    estimatedMonthlyCost,
    projectedYearlyCost: estimatedMonthlyCost * 12,
    expectedMonthlyIncome: 0,
    activeCount: { expense: next.length, income: 0 },
    percentOfIncome:
      averageMonthlyIncome > 0 ? Math.round((estimatedMonthlyCost / averageMonthlyIncome) * 1000) / 10 : null,
  };
};
