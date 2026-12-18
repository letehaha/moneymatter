import { api } from '@/api/_api';
import type { LoanApiResponse, LoanBalanceHistoryPoint, LoanPaymentSplitApi } from '@bt/shared/types';
import { LOAN_TYPE } from '@bt/shared/types';

// The loan wire shape lives in @bt/shared/types, shared with the backend serializer so the two can't drift.
export type { LoanApiResponse as LoanApi };

export const getLoans = async (): Promise<LoanApiResponse[]> => {
  return api.get('/loans');
};

export const getLoanById = async ({ id }: { id: string }): Promise<LoanApiResponse> => {
  return api.get(`/loans/${id}`);
};

/**
 * Outstanding-balance series in the loan's native currency: the anchor snapshot
 * followed by one cumulative end-of-day point per payment day. Unlike the
 * generic `/stats/balance-history` (base-currency figures), these amounts share
 * units with `originalPrincipal` and the loan's own currency formatting.
 */
export const getLoanBalanceHistory = async ({ id }: { id: string }): Promise<LoanBalanceHistoryPoint[]> => {
  return api.get(`/loans/${id}/balance-history`);
};

/** Every payment of the loan with its principal/interest/fees split, oldest first, decimals in the loan's currency. */
export const getLoanPaymentSplits = async ({ id }: { id: string }): Promise<LoanPaymentSplitApi[]> => {
  return api.get(`/loans/${id}/payment-splits`);
};

/** Amounts in and out are decimals; never send cents. */
export interface CreateLoanPayload {
  name: string;
  currencyCode: string;
  initialBalance: number;

  loanType: LOAN_TYPE;
  originalPrincipal: number;
  interestRate: number;
  termMonths?: number | null;
  startDate: string;
  minPayment?: number | null;
  plannedPayment?: number | null;
  fixedPrincipal?: number | null;
  paymentDayOfMonth?: number | null;
  lenderName?: string | null;
  accountNumber?: string | null;
  securedByAccountId?: string | null;
  countPrincipalAsSpending?: boolean;
  paymentTagIds?: string[];
  /** Null files payments without a category under the user's default category. */
  defaultCategoryId?: string | null;
}

export const createLoan = async (payload: CreateLoanPayload): Promise<LoanApiResponse> => {
  return api.post('/loans', payload);
};

/**
 * All fields optional (empty body rejected). No `currencyCode`/`loanType` – currency
 * switch unsupported, loanType is UI-only. `currentBalance` is positive; the service
 * flips the sign before writing to Accounts.currentBalance.
 */
export interface UpdateLoanPayload {
  name?: string;
  currentBalance?: number;
  /** 'yyyy-MM-dd' date the balance correction is asserted as-of. Only sent when currentBalance is included. */
  currentBalanceAsOf?: string;
  interestRate?: number;
  termMonths?: number | null;
  startDate?: string;
  minPayment?: number | null;
  plannedPayment?: number | null;
  fixedPrincipal?: number | null;
  paymentDayOfMonth?: number | null;
  lenderName?: string | null;
  accountNumber?: string | null;
  securedByAccountId?: string | null;
  countPrincipalAsSpending?: boolean;
  /** Replaces the list; [] clears it. */
  paymentTagIds?: string[];
  /**
   * Writes the loan's `countPrincipalAsSpending` onto the loan owner's same-currency payments.
   * Household members' payments keep their own setting.
   */
  applyToExistingPayments?: boolean;
  defaultCategoryId?: string | null;
  /** Moves past payments still in the old effective default category (loan's, else user's) to the new one. */
  recategorizePastPayments?: boolean;
}

export const updateLoan = async ({ id, ...payload }: UpdateLoanPayload & { id: string }): Promise<LoanApiResponse> => {
  return api.patch(`/loans/${id}`, payload);
};

export const deleteLoan = async ({ id }: { id: string }): Promise<void> => {
  return api.delete(`/loans/${id}`);
};

interface LinkLoanPaymentsResponse {
  loan: LoanApiResponse;
  /** Number of transactions converted into payments. */
  linkedCount: number;
}

/**
 * Converts expense transactions into transfer-to-loan payments. Backend refuses with
 * `loanPaymentOverpayConfirmationRequired` on overpay; retry with `confirmOverpay: true`.
 */
export const linkLoanPayments = async ({
  id,
  transactionIds,
  principals,
  interests,
  confirmOverpay,
}: {
  id: string;
  transactionIds: string[];
  /** Decimal loan-leg amount by transaction id; same-currency rows only. Omitted rows link at the full amount. */
  principals?: Record<string, number>;
  /** Decimal interest by transaction id; same-currency rows only. */
  interests?: Record<string, number>;
  confirmOverpay?: boolean;
}): Promise<LinkLoanPaymentsResponse> => {
  return api.post(`/loans/${id}/link-payments`, { transactionIds, principals, interests, confirmOverpay });
};

interface UnlinkLoanPaymentResponse {
  loan: LoanApiResponse;
  /** Id of the expense transaction that was restored from the deleted loan-side leg. */
  restoredTransactionId: string;
}

/**
 * Delete the loan-side leg of a linked payment and restore the original
 * expense transaction. The loan balance is recalculated after unlinking.
 */
export const unlinkLoanPayment = async ({
  id,
  transactionId,
}: {
  id: string;
  transactionId: string;
}): Promise<UnlinkLoanPaymentResponse> => {
  return api.post(`/loans/${id}/unlink-payment`, { transactionId });
};
