import { type LoanApi, getLoans } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { formatUIAmount } from '@/js/helpers';
import { ROUTES_NAMES } from '@/routes';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  type AccountModel,
  LOAN_TYPE,
  SHARE_PERMISSIONS,
} from '@bt/shared/types';
import { createTestingPinia } from '@pinia/testing';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import * as dataMocks from '@tests/mocks';
import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';

import LinkedLoansCard from './linked-loans-card.vue';

vi.mock('@/api/loans', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/loans')>()),
  getLoans: vi.fn(),
}));

const FLAT = {
  ...dataMocks.ACCOUNTS[0]!,
  accountCategory: ACCOUNT_CATEGORIES.asset,
  currentBalance: 7_000,
  refCurrentBalance: 300_000,
} as AccountModel;

const loan = (overrides: Partial<LoanApi>) =>
  ({
    id: 'loan-1',
    name: 'Mortgage',
    status: ACCOUNT_STATUSES.active,
    refCurrentBalance: -200_000,
    loanDetails: { loanType: LOAN_TYPE.mortgage, securedByAccountId: FLAT.id },
    logoDomain: null,
    logoInitials: null,
    logoColor: null,
    logoIcon: null,
    logoImageId: null,
    ...overrides,
  }) as LoanApi;

const mountCard = async ({
  account = FLAT,
  cached,
  hideSummary,
  showTerms,
  bare,
  title,
}: {
  account?: AccountModel;
  cached?: LoanApi[];
  hideSummary?: boolean;
  showTerms?: boolean;
  bare?: boolean;
  title?: string;
} = {}) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cached) queryClient.setQueryData(VUE_QUERY_CACHE_KEYS.loansList, cached);
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/loans/:id', name: ROUTES_NAMES.loanDetail, component: { template: '<div />' } },
    ],
  });

  const wrapper = mount(LinkedLoansCard, {
    props: { account, hideSummary, showTerms, bare, title },
    global: {
      plugins: [
        createTestingPinia({
          createSpy: vi.fn,
          initialState: {
            user: { user: dataMocks.USER },
            currencies: {
              currencies: dataMocks.USER_CURRENCIES,
              systemCurrencies: dataMocks.SYSTEM_CURRENCIES,
              baseCurrency: dataMocks.USER_BASE_CURRENCY,
            },
          },
        }),
        [VueQueryPlugin, { queryClient }],
        router,
        createI18n({ legacy: false, locale: 'en', missingWarn: false, fallbackWarn: false, messages: { en: {} } }),
      ],
    },
  });
  await flushPromises();
  return { wrapper, queryClient };
};

describe('LinkedLoansCard', () => {
  beforeEach(() => {
    vi.mocked(getLoans).mockReset();
  });

  it('shows base-currency equity, debt and loan to value for the loans linked to this account', async () => {
    const { wrapper } = await mountCard({
      cached: [
        loan({}),
        loan({ id: 'loan-2', name: 'Other', loanDetails: { securedByAccountId: 'other' } as LoanApi['loanDetails'] }),
      ],
    });

    const baseAmount = ({ amount }: { amount: number }) =>
      formatUIAmount(amount, { currency: dataMocks.USER_BASE_CURRENCY_CODE });
    expect(wrapper.findAll('dd').map((node) => node.text())).toEqual([
      baseAmount({ amount: 100_000 }),
      baseAmount({ amount: 200_000 }),
      '66.7%',
    ]);
    expect(wrapper.findAll('li')).toHaveLength(1);
  });

  it('leaves archived loans out of the figures and the list', async () => {
    const { wrapper } = await mountCard({
      cached: [loan({}), loan({ id: 'loan-2', name: 'Refinanced', status: ACCOUNT_STATUSES.archived })],
    });

    expect(wrapper.text()).toContain('66.7%');
    expect(wrapper.text()).not.toContain('Refinanced');
  });

  it('shows the empty state and the link button without counted loans', async () => {
    const { wrapper } = await mountCard({ cached: [loan({ status: ACCOUNT_STATUSES.archived })] });

    expect(wrapper.text()).toContain('pages.account.linkedLoans.empty');
    expect(wrapper.text()).toContain('pages.account.linkedLoans.linkLoan');
    expect(wrapper.findAll('li')).toHaveLength(0);
  });

  it('lists the loans without the figures when the page shows them elsewhere', async () => {
    const { wrapper } = await mountCard({ cached: [loan({})], hideSummary: true });

    expect(wrapper.find('dl').exists()).toBe(false);
    expect(wrapper.findAll('li')).toHaveLength(1);
  });

  it('adds the rate, planned payment and payoff month of each loan on request', async () => {
    const { wrapper } = await mountCard({
      cached: [
        loan({
          currencyCode: 'USD',
          loanDetails: {
            loanType: LOAN_TYPE.mortgage,
            securedByAccountId: FLAT.id,
            interestRate: 5.1,
            plannedPayment: null,
          } as LoanApi['loanDetails'],
          projection: { payoffDate: '2048-03-01' } as LoanApi['projection'],
        }),
      ],
      hideSummary: true,
      showTerms: true,
    });

    expect(wrapper.findAll('dd').map((node) => node.text())).toEqual(['5.10%', '—', 'Mar 2048']);
  });

  it('swaps the link button for the manage menu once a loan is linked, under the given title', async () => {
    const { wrapper } = await mountCard({ cached: [loan({})], hideSummary: true, bare: true, title: 'Equity' });

    expect(wrapper.find('h3').text()).toBe('Equity');
    expect(wrapper.text()).toContain('pages.account.linkedLoans.manage');
    expect(wrapper.text()).not.toContain('pages.account.linkedLoans.linkLoan');
  });

  it('renders nothing for a member the account is shared with', async () => {
    const { wrapper } = await mountCard({
      account: {
        ...FLAT,
        share: { isOwner: false, permission: SHARE_PERMISSIONS.manage },
      } as AccountModel,
      cached: [loan({})],
    });

    expect(wrapper.find('section').exists()).toBe(false);
  });

  it('offers a retry when the loans never loaded', async () => {
    vi.mocked(getLoans).mockRejectedValue(new Error('offline'));
    const { wrapper } = await mountCard();

    expect(wrapper.text()).toContain('pages.account.linkedLoans.loadError');
  });

  it('shows the empty state, not an error, when only a background refetch fails', async () => {
    vi.mocked(getLoans).mockRejectedValue(new Error('offline'));
    const { wrapper, queryClient } = await mountCard({ cached: [] });
    await queryClient.refetchQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
    await flushPromises();

    expect(wrapper.text()).toContain('pages.account.linkedLoans.empty');
    expect(wrapper.text()).not.toContain('pages.account.linkedLoans.loadError');
  });
});
