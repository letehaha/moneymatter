import type { LoanApi } from '@/api/loans';
import { ACCOUNT_STATUSES } from '@bt/shared/types';
import { describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const loansData = ref<LoanApi[] | undefined>(undefined);

vi.mock('@/composable/data-queries/loans', () => ({
  useLoans: () => ({ data: loansData, isLoading: ref(false), isLoadingError: ref(false), refetch: vi.fn() }),
}));

import { useLoansSecuredBy } from './use-loans-secured-by';

const loan = ({
  id,
  securedByAccountId,
  status = ACCOUNT_STATUSES.active,
}: {
  id: string;
  securedByAccountId: string | null;
  status?: ACCOUNT_STATUSES;
}) => ({ id, status, loanDetails: { securedByAccountId } }) as LoanApi;

const LOANS = [
  loan({ id: 'flat-mortgage', securedByAccountId: 'flat' }),
  loan({ id: 'flat-refinanced', securedByAccountId: 'flat', status: ACCOUNT_STATUSES.archived }),
  loan({ id: 'car-loan', securedByAccountId: 'car' }),
  loan({ id: 'unsecured', securedByAccountId: null }),
];

const ids = ({ loans }: { loans: LoanApi[] }) => loans.map(({ id }) => id);

describe('useLoansSecuredBy', () => {
  it('keeps only the loans secured by the account', () => {
    loansData.value = LOANS;

    expect(ids({ loans: useLoansSecuredBy({ accountId: 'flat' }).loans.value })).toEqual([
      'flat-mortgage',
      'flat-refinanced',
    ]);
    expect(ids({ loans: useLoansSecuredBy({ accountId: 'car' }).loans.value })).toEqual(['car-loan']);
  });

  it.each([undefined, ''])('returns no loans, not every loan, for the account id %j', (accountId) => {
    loansData.value = LOANS;

    expect(useLoansSecuredBy({ accountId }).loans.value).toEqual([]);
  });

  it('never matches an unsecured loan', () => {
    loansData.value = [loan({ id: 'unsecured', securedByAccountId: null })];

    expect(useLoansSecuredBy({ accountId: 'flat' }).loans.value).toEqual([]);
  });

  it('drops archived loans on request', () => {
    loansData.value = LOANS;

    expect(ids({ loans: useLoansSecuredBy({ accountId: 'flat', excludeArchived: true }).loans.value })).toEqual([
      'flat-mortgage',
    ]);
  });

  it('follows the account id and the loaded loans', () => {
    loansData.value = undefined;
    const accountId = ref<string | undefined>(undefined);
    const { loans } = useLoansSecuredBy({ accountId });
    expect(loans.value).toEqual([]);

    loansData.value = LOANS;
    accountId.value = 'car';
    expect(ids({ loans: loans.value })).toEqual(['car-loan']);
  });
});
