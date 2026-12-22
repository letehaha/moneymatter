import {
  type LoanApiResponse,
  type LoanBalanceHistoryPoint,
  type LoanPaymentSplitApi,
  type RecordId,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
} from '@bt/shared/types';

import { makeRequest } from './common';
import { buildTransactionPayload, createTransaction } from './transactions';

export async function getLoans<R extends boolean | undefined = undefined>({ raw }: { raw?: R } = {}) {
  return makeRequest<LoanApiResponse[], R>({
    method: 'get',
    url: '/loans',
    raw,
  });
}

export async function getLoanById<R extends boolean | undefined = undefined>({ id, raw }: { id: string; raw?: R }) {
  return makeRequest<LoanApiResponse, R>({
    method: 'get',
    url: `/loans/${id}`,
    raw,
  });
}

export async function getLoanBalanceHistory<R extends boolean | undefined = undefined>({
  id,
  raw,
}: {
  id: string;
  raw?: R;
}) {
  return makeRequest<LoanBalanceHistoryPoint[], R>({
    method: 'get',
    url: `/loans/${id}/balance-history`,
    raw,
  });
}

export async function getLoanPaymentSplits<R extends boolean | undefined = undefined>({
  id,
  raw,
}: {
  id: string;
  raw?: R;
}) {
  return makeRequest<LoanPaymentSplitApi[], R>({
    method: 'get',
    url: `/loans/${id}/payment-splits`,
    raw,
  });
}

export async function createLoan<R extends boolean | undefined = undefined>({
  payload,
  raw,
}: {
  payload: Record<string, unknown>;
  raw?: R;
}) {
  return makeRequest<LoanApiResponse, R>({
    method: 'post',
    url: '/loans',
    payload,
    raw,
  });
}

export async function updateLoan<R extends boolean | undefined = undefined>({
  id,
  payload,
  raw,
}: {
  id: string;
  payload: Record<string, unknown>;
  raw?: R;
}) {
  return makeRequest<LoanApiResponse, R>({
    method: 'patch',
    url: `/loans/${id}`,
    payload,
    raw,
  });
}

export async function deleteLoan<R extends boolean | undefined = undefined>({ id, raw }: { id: string; raw?: R }) {
  return makeRequest<undefined, R>({
    method: 'delete',
    url: `/loans/${id}`,
    raw,
  });
}

export async function appendLoanNote<R extends boolean | undefined = undefined>({
  id,
  text,
  raw,
}: {
  id: string;
  text: string;
  raw?: R;
}) {
  return makeRequest<LoanApiResponse, R>({
    method: 'post',
    url: `/loans/${id}/events`,
    payload: { text },
    raw,
  });
}

export async function linkLoanPayments<R extends boolean | undefined = undefined>({
  id,
  transactionIds,
  confirmOverpay,
  principals,
  interests,
  raw,
}: {
  id: string;
  transactionIds: string[];
  confirmOverpay?: boolean;
  principals?: Record<string, number>;
  interests?: Record<string, number>;
  raw?: R;
}) {
  return makeRequest<{ loan: LoanApiResponse; linkedCount: number }, R>({
    method: 'post',
    url: `/loans/${id}/link-payments`,
    payload: { transactionIds, confirmOverpay, principals, interests },
    raw,
  });
}

export async function unlinkLoanPayment<R extends boolean | undefined = undefined>({
  id,
  transactionId,
  raw,
}: {
  id: string;
  transactionId: string;
  raw?: R;
}) {
  return makeRequest<{ loan: LoanApiResponse; restoredTransactionId: string }, R>({
    method: 'post',
    url: `/loans/${id}/unlink-payment`,
    payload: { transactionId },
    raw,
  });
}

export function buildCreateLoanPayload(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Test loan',
    currencyCode: 'USD',
    initialBalance: 200_000,
    loanType: 'mortgage',
    originalPrincipal: 200_000,
    interestRate: 6,
    termMonths: 360,
    startDate: '2020-06-15',
    plannedPayment: 1_200,
    minPayment: 1_200,
    paymentDayOfMonth: 15,
    lenderName: 'Chase',
    accountNumber: '4521',
    ...overrides,
  };
}

export const createExpense = async ({ accountId, amount }: { accountId: string; amount: number }) => {
  const [tx] = await createTransaction({
    payload: buildTransactionPayload({
      accountId: accountId as RecordId,
      amount,
      transactionType: TRANSACTION_TYPES.expense,
    }),
    raw: true,
  });
  return tx;
};

/** A loan payment from `accountId`; `principal` is the loan leg, the rest of `amount` is interest. */
export const buildLoanPaymentPayload = ({
  accountId,
  loanId,
  amount,
  principal = amount,
  categoryId,
  time,
  countPrincipalAsSpending,
  loanInterest,
  omitCategory,
}: {
  accountId: string;
  loanId: string;
  amount: number;
  principal?: number;
  categoryId?: string;
  time?: string;
  countPrincipalAsSpending?: boolean;
  loanInterest?: number;
  /** Sends no `categoryId`, unlike the default `buildTransactionPayload`, which sends the default category. */
  omitCategory?: boolean;
}) => ({
  ...buildTransactionPayload({
    accountId: accountId as RecordId,
    amount,
    transactionType: TRANSACTION_TYPES.expense,
    ...(categoryId ? { categoryId: categoryId as RecordId } : {}),
    ...(time ? { time } : {}),
  }),
  transferNature: TRANSACTION_TRANSFER_NATURE.transfer_to_loan,
  destinationAccountId: loanId as RecordId,
  destinationAmount: principal,
  ...(countPrincipalAsSpending !== undefined ? { countPrincipalAsSpending } : {}),
  ...(loanInterest !== undefined ? { loanInterest } : {}),
  ...(omitCategory ? { categoryId: undefined } : {}),
});

export const payLoan = async (params: Parameters<typeof buildLoanPaymentPayload>[0]) => {
  const [cashLeg, loanLeg] = await createTransaction({ payload: buildLoanPaymentPayload(params), raw: true });
  return { cashLeg, loanLeg: loanLeg! };
};
