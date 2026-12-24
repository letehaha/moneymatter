import type { AccountGroups } from '@/common/types/models';
import { useUserSettings } from '@/composable/data-queries/user-settings';
import { AccountModel } from '@bt/shared/types';
import { computed } from 'vue';

import { groupHasVisibleAccount, isZeroBalanceAccount } from './zero-balance';

/**
 * Shared read/write access to the "hide zero balances" preference. `includeCreditLimitInStats` is
 * threaded in so the zero check lines up with the balances rendered on the rows.
 */
export const useHideZeroBalances = () => {
  const { data: userSettings, patch, isPatching } = useUserSettings();

  const hideZeroBalances = computed(() => !!userSettings.value?.hideZeroBalances);
  const includeCreditLimit = computed(() => !!userSettings.value?.includeCreditLimitInStats);

  const filterAccounts = (accounts: AccountModel[]): AccountModel[] =>
    hideZeroBalances.value
      ? accounts.filter((account) => !isZeroBalanceAccount({ account, includeCreditLimit: includeCreditLimit.value }))
      : accounts;

  const isGroupVisible = (group: AccountGroups): boolean =>
    !hideZeroBalances.value || groupHasVisibleAccount({ group, includeCreditLimit: includeCreditLimit.value });

  const setHideZeroBalances = (value: boolean) => patch({ hideZeroBalances: value });

  return { hideZeroBalances, filterAccounts, isGroupVisible, setHideZeroBalances, isUpdating: isPatching };
};
