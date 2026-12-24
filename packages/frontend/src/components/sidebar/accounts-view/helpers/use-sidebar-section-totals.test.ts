import { ACCOUNT_CATEGORIES, type AccountModel, type SidebarSectionsConfig } from '@bt/shared/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

import { useSidebarSectionTotals } from './use-sidebar-section-totals';

const mockActiveAccounts = ref<AccountModel[]>([]);
const mockIsAccountsError = ref(false);
const mockAccountGroups = ref<{ id: string; accounts: AccountModel[]; childGroups: [] }[]>([]);
const mockUserSettings = ref<{
  includeSharedAccountsInSidebarTotal?: boolean;
  sidebarSections?: Partial<SidebarSectionsConfig>;
  sidebarSectionsOrder?: string[];
}>({});

vi.mock('pinia', async (importOriginal) => ({
  ...(await importOriginal<typeof import('pinia')>()),
  storeToRefs: (store: Record<string, unknown>) => store,
}));

vi.mock('@/stores', () => ({
  useAccountsStore: () => ({
    activeAccounts: mockActiveAccounts,
    isAccountsFetched: ref(true),
    isAccountsError: mockIsAccountsError,
  }),
  useCurrenciesStore: () => ({ baseCurrency: ref({ currency: { code: 'USD' } }) }),
}));

vi.mock('@/composable/data-queries/user-settings', () => ({
  useUserSettings: () => ({ data: mockUserSettings, patch: vi.fn(), patchAsync: vi.fn(), isPatching: ref(false) }),
}));

vi.mock('@/composable/data-queries/account-groups', () => ({
  useAccountGroupsQuery: () => ({ data: mockAccountGroups, isLoading: ref(false) }),
}));

vi.mock('@/composable/data-queries/loans', () => ({ useLoans: () => ({ data: ref([]) }) }));

vi.mock('@/composable/data-queries/portfolio-summary', () => ({
  usePortfolioSummaries: () => ({ data: ref([]), isLoading: ref(false) }),
}));

vi.mock('@/composable/data-queries/venture/deals', () => ({ useVentureDeals: () => ({ data: ref(undefined) }) }));

vi.mock('@/composable/use-idle-enabled', () => ({ useIdleEnabled: () => ref(false) }));

const makeAccount = ({
  id,
  accountCategory,
  refCurrentBalance = 0,
  isSharedWithMe = false,
}: {
  id: string;
  accountCategory: ACCOUNT_CATEGORIES;
  refCurrentBalance?: number;
  isSharedWithMe?: boolean;
}): AccountModel =>
  ({
    id,
    accountCategory,
    currencyCode: 'USD',
    currentBalance: refCurrentBalance,
    refCurrentBalance,
    creditLimit: 0,
    refCreditLimit: 0,
    ...(isSharedWithMe ? { share: { isOwner: false } } : {}),
  }) as AccountModel;

describe('useSidebarSectionTotals', () => {
  beforeEach(() => {
    mockActiveAccounts.value = [];
    mockIsAccountsError.value = false;
    mockAccountGroups.value = [];
    mockUserSettings.value = {};
  });

  it('lists only cash-category accounts in the Bank list', () => {
    mockActiveAccounts.value = [
      makeAccount({ id: 'checking', accountCategory: ACCOUNT_CATEGORIES.general }),
      makeAccount({ id: 'card', accountCategory: ACCOUNT_CATEGORIES.creditCard }),
      makeAccount({ id: 'flat', accountCategory: ACCOUNT_CATEGORIES.asset }),
      makeAccount({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle }),
      makeAccount({ id: 'mortgage', accountCategory: ACCOUNT_CATEGORIES.loan }),
    ];

    const { accountsWithoutGroups } = useSidebarSectionTotals();

    expect(accountsWithoutGroups.value.map((account) => account.id)).toEqual(['checking', 'card']);
  });

  it('shows the bank section only when it has accounts or groups, or accounts failed to load', () => {
    const { bankVisible } = useSidebarSectionTotals();
    expect(bankVisible.value).toBe(false);

    mockActiveAccounts.value = [makeAccount({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle })];
    expect(bankVisible.value).toBe(false);

    mockActiveAccounts.value = [makeAccount({ id: 'checking', accountCategory: ACCOUNT_CATEGORIES.general })];
    expect(bankVisible.value).toBe(true);

    mockActiveAccounts.value = [];
    mockAccountGroups.value = [{ id: 'group', accounts: [], childGroups: [] }];
    expect(bankVisible.value).toBe(true);

    mockAccountGroups.value = [];
    mockIsAccountsError.value = true;
    expect(bankVisible.value).toBe(true);
  });

  it('leaves opted-out shared assets and vehicles out of their totals', () => {
    mockUserSettings.value = { includeSharedAccountsInSidebarTotal: false };
    mockActiveAccounts.value = [
      makeAccount({ id: 'flat', accountCategory: ACCOUNT_CATEGORIES.asset, refCurrentBalance: 100 }),
      makeAccount({
        id: 'shared-house',
        accountCategory: ACCOUNT_CATEGORIES.asset,
        refCurrentBalance: 500,
        isSharedWithMe: true,
      }),
      makeAccount({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle, refCurrentBalance: 30 }),
      makeAccount({
        id: 'shared-car',
        accountCategory: ACCOUNT_CATEGORIES.vehicle,
        refCurrentBalance: 70,
        isSharedWithMe: true,
      }),
    ];

    const { sectionSummaries } = useSidebarSectionTotals();

    expect(sectionSummaries.value.assets.total?.total).toBe(100);
    expect(sectionSummaries.value.vehicles.total?.total).toBe(30);
  });

  it.each([
    { sectionOn: true, category: ACCOUNT_CATEGORIES.asset, isVisible: true },
    { sectionOn: false, category: ACCOUNT_CATEGORIES.asset, isVisible: false },
    { sectionOn: true, category: ACCOUNT_CATEGORIES.general, isVisible: false },
  ])(
    'shows the assets section when it is on ($sectionOn) and an asset exists ($category)',
    ({ sectionOn, category, isVisible }) => {
      mockUserSettings.value = { sidebarSections: { assets: sectionOn } };
      mockActiveAccounts.value = [makeAccount({ id: 'account', accountCategory: category })];

      const { visibleSections } = useSidebarSectionTotals();

      expect(visibleSections.value.includes('assets')).toBe(isVisible);
    },
  );

  it("lists sections in the user's order, with unknown keys dropped and unplaced sections last", () => {
    mockUserSettings.value = { sidebarSectionsOrder: ['assets', 'retired-section', 'vehicles', 'assets'] };
    mockActiveAccounts.value = [
      makeAccount({ id: 'flat', accountCategory: ACCOUNT_CATEGORIES.asset }),
      makeAccount({ id: 'car', accountCategory: ACCOUNT_CATEGORIES.vehicle }),
    ];

    const { visibleSections } = useSidebarSectionTotals();

    expect(visibleSections.value).toEqual(['assets', 'vehicles', 'portfolios']);
  });
});
