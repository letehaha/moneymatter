import {
  DeleteAccountPayload,
  UnlinkAccountFromBankConnectionPayload,
  deleteAccount as apiDeleteAccount,
  editAccount as apiEditAccount,
  loadAccounts as apiLoadAccounts,
  unlinkAccountFromBankConnection as apiUnlinkAccountFromBankConnection,
} from '@/api';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { isBankAccount } from '@/common/utils/bank-row-permissions';
import { hasAccountWriteAccess } from '@/composable/use-account-access';
import { registerFallbackCurrencyMeta } from '@/js/helpers/currency-decimals';
import {
  ACCOUNT_CATEGORIES,
  ACCOUNT_STATUSES,
  ACCOUNT_TYPES,
  type AccountModel,
  AccountWithRelinkStatus,
  getAccountCategoryMeta,
  isDedicatedFlowAccountCategory,
} from '@bt/shared/types';
import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { defineStore, storeToRefs } from 'pinia';
import { computed, ref, watch } from 'vue';

import { useUserStore } from './user';

// accountCategory: a change into or out of a value-tracked category rewrites the account's adjustment rows.
const BALANCE_AFFECTING_FIELDS = [
  'initialBalance',
  'currentBalance',
  'creditLimit',
  'excludeFromStats',
  'accountCategory',
];

/** Offered only as a transfer side: income, expense, plan, automation and import pickers leave it out. */
export const isTransferOnlyAccount = ({ account }: { account: Pick<AccountModel, 'accountCategory'> }) =>
  getAccountCategoryMeta({ category: account.accountCategory }).valueTracked;

export const useAccountsStore = defineStore('accounts', () => {
  const queryClient = useQueryClient();
  const { isUserExists } = storeToRefs(useUserStore());

  const accountsRecord = ref<Record<string, AccountWithRelinkStatus>>({});

  const {
    data: accounts,
    refetch: refetchAccounts,
    isFetched: isAccountsFetched,
    isError: isAccountsError,
  } = useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.allAccounts,
    queryFn: apiLoadAccounts,
    staleTime: Infinity,
    placeholderData: [],
    enabled: isUserExists,
  });

  // id→account map for O(1) lookups. Rebuilt (not upserted) so a deleted id is
  // pruned rather than lingering as a ghost consumers can still resolve.
  watch(accounts, (value) => {
    accountsRecord.value = Object.fromEntries((value ?? []).map((acc) => [acc.id, acc]));
    // A shared account in a custom currency the viewer never defined still has to render as one.
    registerFallbackCurrencyMeta({
      entries: (value ?? []).map((acc) => ({ code: acc.currencyCode, meta: acc.currencyMeta })),
    });
  });

  const accountsCurrencyCodes = computed(() => [...new Set(accounts.value?.map((item) => item.currencyCode) ?? [])]);

  const systemAccounts = computed(() => accounts.value?.filter((item) => item.type === ACCOUNT_TYPES.system) ?? []);
  const activeAccounts = computed(
    () => accounts.value?.filter((item) => item.status === ACCOUNT_STATUSES.active) ?? [],
  );
  const activeSystemAccounts = computed(() =>
    systemAccounts.value.filter((item) => item.status === ACCOUNT_STATUSES.active),
  );
  // Active accounts first, archived appended at the end — so selectors can render
  // archived as de-emphasized entries without losing access to them.
  const systemAccountsActiveFirst = computed(() => [
    ...activeSystemAccounts.value,
    ...systemAccounts.value.filter((item) => item.status === ACCOUNT_STATUSES.archived),
  ]);

  // The backend rejects any income/expense/transfer targeting a vehicle (its value comes from the
  // depreciation model and overrides), so vehicles never appear in pickers. Transfer-only accounts
  // stay here and are dropped from the income/expense lists below.
  const transferDestinationAccountsActiveFirst = computed(() =>
    systemAccountsActiveFirst.value.filter((item) => item.accountCategory !== ACCOUNT_CATEGORIES.vehicle),
  );
  const txTargetableAccountsActiveFirst = computed(() =>
    transferDestinationAccountsActiveFirst.value.filter((item) => !isTransferOnlyAccount({ account: item })),
  );

  // Loans are liabilities — money only flows in via transfer_to_loan, never out.
  // Hide them from source pickers; they stay in the destination lists.
  // Read-only shares are dropped too: picking one disables the whole transaction form.
  const transferSourceAccountsActiveFirst = computed(() =>
    transferDestinationAccountsActiveFirst.value.filter(
      (item) => item.accountCategory !== ACCOUNT_CATEGORIES.loan && hasAccountWriteAccess({ account: item }),
    ),
  );
  const txTargetableSourceAccountsActiveFirst = computed(() =>
    transferSourceAccountsActiveFirst.value.filter((item) => !isTransferOnlyAccount({ account: item })),
  );

  // Loan and vehicle balances are replayed from their transactions, which would count a plan
  // as money that already moved. Plans are owner-only: the backend rejects one on an account
  // shared with the user.
  const plannedTargetableAccountsActiveFirst = computed(() => {
    const targetable = (accounts.value ?? []).filter(
      (item) =>
        !isDedicatedFlowAccountCategory(item.accountCategory) &&
        !isTransferOnlyAccount({ account: item }) &&
        (!item.share || item.share.isOwner === true),
    );

    return [
      ...targetable.filter((item) => item.status === ACCOUNT_STATUSES.active),
      ...targetable.filter((item) => item.status === ACCOUNT_STATUSES.archived),
    ];
  });

  // Vehicle and loan balances are derived (depreciation model / loan anchor), so imports never touch them.
  // A bank-linked account is a target only once it has a seam: the backend imports its pre-seam rows
  // and skips the rest, which the provider sync owns.
  const importLinkableAccounts = computed(() =>
    (accounts.value ?? []).filter(
      (item) =>
        !isDedicatedFlowAccountCategory(item.accountCategory) &&
        !isTransferOnlyAccount({ account: item }) &&
        (!isBankAccount({ account: item }) || !!item.bankSeamAt),
    ),
  );

  /**
   * Accounts that need to be re-linked due to schema migration.
   * These are Enable Banking accounts where externalId doesn't match identification_hash.
   */
  const accountsNeedingRelink = computed(() => accounts.value?.filter((item) => item.needsRelink) ?? []);

  const editAccount = async ({ id, ...data }: Parameters<typeof apiEditAccount>[0]) => {
    await apiEditAccount({ id, ...data });
    await refetchAccounts();

    queryClient.invalidateQueries({
      queryKey: VUE_QUERY_CACHE_KEYS.accountGroups,
    });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.loansList });
    queryClient.invalidateQueries({ queryKey: VUE_QUERY_CACHE_KEYS.vehiclesList });

    if (BALANCE_AFFECTING_FIELDS.some((field) => field in data)) {
      queryClient.invalidateQueries({
        predicate: (query) => {
          const queryKey = query.queryKey as string[];
          return queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange);
        },
      });
    }
  };

  const deleteAccount = async ({ id, removePortfolioTransfers }: DeleteAccountPayload) => {
    await apiDeleteAccount({ id, removePortfolioTransfers });
    await refetchAccounts();
    // Invalidate all queries that depend on transaction changes
    // since deleting an account will delete all associated transactions
    queryClient.invalidateQueries({
      predicate: (query) => {
        const queryKey = query.queryKey as string[];
        return queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange);
      },
    });
  };

  const unlinkAccountFromBankConnection = async ({ id }: UnlinkAccountFromBankConnectionPayload) => {
    await apiUnlinkAccountFromBankConnection({ id });
    await refetchAccounts();

    // The account-details transactions list is an infinite query that retains
    // every page the user scrolled (staleTime: Infinity). A plain invalidate
    // makes TanStack refetch *all* of those pages one-by-one (from=0,10,…,N) — a
    // request storm that scales with scroll depth. Reset it instead: drop the
    // cached pages and reload only the first page.
    const [, accountTransactionsSegment] = VUE_QUERY_CACHE_KEYS.accountSpecificTransactions;
    queryClient.resetQueries({ queryKey: VUE_QUERY_CACHE_KEYS.accountSpecificTransactions });

    // Everything else that depends on the now-rewritten transactions / bank
    // connection still needs a normal invalidate (none of these are multi-page
    // infinite caches, so they cost one request each). Skip the account-specific
    // list — it was already reset above.
    queryClient.invalidateQueries({
      predicate: (query) => {
        const queryKey = query.queryKey as string[];
        if (queryKey.includes(accountTransactionsSegment)) return false;
        return (
          queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange) ||
          queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.bankConnectionChange)
        );
      },
    });
  };

  return {
    accounts,
    accountsRecord,
    activeAccounts,
    systemAccounts,
    activeSystemAccounts,
    systemAccountsActiveFirst,
    txTargetableAccountsActiveFirst,
    txTargetableSourceAccountsActiveFirst,
    transferSourceAccountsActiveFirst,
    transferDestinationAccountsActiveFirst,
    plannedTargetableAccountsActiveFirst,
    importLinkableAccounts,
    accountsCurrencyCodes,
    accountsNeedingRelink,
    isAccountsFetched,
    isAccountsError,

    loadAccounts: refetchAccounts,
    refetchAccounts,

    editAccount,
    deleteAccount,
    unlinkAccountFromBankConnection,
  };
});
