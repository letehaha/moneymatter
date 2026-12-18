import {
  type LoanApiResponse,
  type LoanDetailsApiResponse,
  type LoanEvent,
  type LoanEventApi,
  type LoanPaymentsSummary,
  type LoanProjection,
} from '@bt/shared/types';
import { moneyToApiDecimal, moneyToApiDecimalOrNull } from '@common/types/money';
import Accounts from '@models/accounts.model';
import type LoanDetails from '@models/loan-details.model';
import Tags from '@models/tags.model';
import { serializeAccount } from '@root/serializers/accounts.serializer';

/** Everything `serializeLoan` reads besides the LoanDetails row. */
export const loanViewInclude = () => [
  { model: Accounts, as: 'account' },
  { model: Tags, as: 'paymentTags', attributes: ['id'], through: { attributes: [] } },
];

// Events store decimals under the historical `fromCents`/`toCents` keys; the wire shape
// calls them `from`/`to` like every other event.
function serializeLoanEvent(event: LoanEvent): LoanEventApi {
  switch (event.type) {
    case 'planned_payment_change':
      return {
        type: event.type,
        at: event.at,
        from: event.fromCents,
        to: event.toCents,
      };
    case 'balance_correction':
      return {
        type: event.type,
        at: event.at,
        from: event.fromCents,
        to: event.toCents,
      };
    case 'rate_change':
    case 'term_change':
    case 'note':
    case 'paid_off':
      // No money fields — the wire shape is identical, so pass the event through.
      return event;
    default: {
      // A new event type that carries money must add a case above; the never
      // assignment fails to compile until it does.
      const unhandled: never = event;
      throw new Error(`serializeLoanEvent: unhandled loan event ${JSON.stringify(unhandled)}`);
    }
  }
}

function serializeLoanDetails(loanDetails: LoanDetails): LoanDetailsApiResponse {
  if (!loanDetails.paymentTags) {
    throw new Error('serializeLoan: loanDetails.paymentTags is missing — use loanViewInclude in the query');
  }
  return {
    id: loanDetails.id,
    loanType: loanDetails.loanType,
    originalPrincipal: moneyToApiDecimal(loanDetails.originalPrincipal),
    refOriginalPrincipal: moneyToApiDecimal(loanDetails.refOriginalPrincipal),
    interestRate: loanDetails.interestRate,
    termMonths: loanDetails.termMonths,
    startDate: loanDetails.startDate,
    balanceAnchorDate: loanDetails.balanceAnchorDate,
    minPayment: moneyToApiDecimalOrNull(loanDetails.minPayment),
    refMinPayment: moneyToApiDecimalOrNull(loanDetails.refMinPayment),
    plannedPayment: moneyToApiDecimalOrNull(loanDetails.plannedPayment),
    refPlannedPayment: moneyToApiDecimalOrNull(loanDetails.refPlannedPayment),
    fixedPrincipal: moneyToApiDecimalOrNull(loanDetails.fixedPrincipal),
    paymentDayOfMonth: loanDetails.paymentDayOfMonth,
    lenderName: loanDetails.lenderName,
    accountNumber: loanDetails.accountNumber,
    securedByAccountId: loanDetails.securedByAccountId,
    countPrincipalAsSpending: loanDetails.countPrincipalAsSpending,
    defaultCategoryId: loanDetails.defaultCategoryId,
    paymentTagIds: loanDetails.paymentTags.map((tag) => tag.id),
    events: (loanDetails.events ?? []).map(serializeLoanEvent),
    createdAt: loanDetails.createdAt.toISOString(),
    updatedAt: loanDetails.updatedAt.toISOString(),
  };
}

export function serializeLoan({
  loanDetails,
  projection,
  paymentsCount,
  firstPaymentAt,
  sameCurrencyPaymentsCount,
  defaultCategoryPaymentsCount,
  paymentsSummary,
}: {
  loanDetails: LoanDetails;
  projection: LoanProjection;
  paymentsCount: number;
  firstPaymentAt: Date | null;
  sameCurrencyPaymentsCount: number;
  defaultCategoryPaymentsCount: number;
  paymentsSummary: LoanPaymentsSummary;
}): LoanApiResponse {
  const account = loanDetails.account;
  if (!account) {
    throw new Error('serializeLoan: loanDetails.account is missing — include Accounts in the query');
  }
  return {
    ...serializeAccount(account),
    loanDetails: serializeLoanDetails(loanDetails),
    projection,
    paymentsCount,
    firstPaymentAt: firstPaymentAt?.toISOString() ?? null,
    sameCurrencyPaymentsCount,
    defaultCategoryPaymentsCount,
    paymentsSummary,
  };
}

export function serializeLoans(
  loans: {
    loanDetails: LoanDetails;
    projection: LoanProjection;
    paymentsCount: number;
    firstPaymentAt: Date | null;
    sameCurrencyPaymentsCount: number;
    defaultCategoryPaymentsCount: number;
    paymentsSummary: LoanPaymentsSummary;
  }[],
): LoanApiResponse[] {
  return loans.map(serializeLoan);
}
