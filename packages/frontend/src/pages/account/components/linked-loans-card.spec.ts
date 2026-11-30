import { type LoanApi, getLoans } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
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

const mountCard = async ({ account = FLAT, cached }: { account?: AccountModel; cached?: LoanApi[] } = {}) => {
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
    props: { account },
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

    const [equity, owed, loanToValue] = wrapper.findAll('dd').map((node) => node.text().replace(/\D/g, ''));
    expect([equity, owed].map((digits) => Number(digits) / (digits!.length > 6 ? 100 : 1))).toEqual([100_000, 200_000]);
    expect(loanToValue).toBe('667');
    expect(wrapper.findAll('li')).toHaveLength(1);
  });

  it('leaves archived loans out of the figures and the list', async () => {
    const { wrapper } = await mountCard({
      cached: [loan({}), loan({ id: 'loan-2', name: 'Refinanced', status: ACCOUNT_STATUSES.archived })],
    });

    expect(wrapper.text()).toContain('66.7%');
    expect(wrapper.text()).not.toContain('Refinanced');
  });

  it('renders nothing without counted loans', async () => {
    const { wrapper } = await mountCard({ cached: [loan({ status: ACCOUNT_STATUSES.archived })] });

    expect(wrapper.find('section').exists()).toBe(false);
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

  it('stays hidden when only a background refetch fails', async () => {
    vi.mocked(getLoans).mockRejectedValue(new Error('offline'));
    const { wrapper, queryClient } = await mountCard({ cached: [] });
    await queryClient.refetchQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
    await flushPromises();

    expect(wrapper.find('section').exists()).toBe(false);
  });
});
