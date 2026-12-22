import {
  createCustomSecurity,
  deleteCustomSecurity,
  deleteCustomSecurityPrice,
  getCustomSecurities,
  saveCustomSecurityPrices,
  updateCustomSecurity,
} from '@/api/custom-securities';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { CUSTOM_SECURITY_LIMITS, type CustomSecurityPriceInput } from '@bt/shared/types/investments';
import { useQuery } from '@tanstack/vue-query';
import { chunk } from 'lodash-es';
import { type MaybeRefOrGetter, toValue } from 'vue';

import { useInvalidatingMutation } from './use-invalidating-mutation';

export const useCustomSecurities = ({ enabled = true }: { enabled?: MaybeRefOrGetter<boolean> } = {}) =>
  useQuery({
    queryKey: VUE_QUERY_CACHE_KEYS.customSecurities,
    queryFn: getCustomSecurities,
    enabled: () => toValue(enabled),
  });

// Refreshed on failure too: an upload can fail after some of its chunks were saved.
const REFRESH_PORTFOLIO_STATE = {
  invalidateKeys: [],
  invalidateOnSettleKeys: [
    [VUE_QUERY_GLOBAL_PREFIXES.securityPriceChange],
    [VUE_QUERY_GLOBAL_PREFIXES.transactionChange],
  ],
};

export const useCreateCustomSecurity = () =>
  useInvalidatingMutation({
    mutationFn: createCustomSecurity,
    invalidateKeys: [VUE_QUERY_CACHE_KEYS.customSecurities],
    successKey: 'dialogs.customInvestment.notifications.created',
    errorKey: 'dialogs.customInvestment.notifications.saveFailed',
  });

export const useUpdateCustomSecurity = () =>
  useInvalidatingMutation({
    mutationFn: updateCustomSecurity,
    ...REFRESH_PORTFOLIO_STATE,
    successKey: 'dialogs.customInvestment.notifications.updated',
    errorKey: 'dialogs.customInvestment.notifications.saveFailed',
  });

export const useDeleteCustomSecurity = () =>
  useInvalidatingMutation({
    mutationFn: deleteCustomSecurity,
    ...REFRESH_PORTFOLIO_STATE,
    successKey: 'dialogs.customInvestment.notifications.deleted',
    errorKey: 'dialogs.customInvestment.notifications.deleteFailed',
  });

export const useSaveCustomSecurityPrices = () =>
  useInvalidatingMutation({
    mutationFn: async ({ id, prices }: { id: string; prices: CustomSecurityPriceInput[] }) => {
      for (const part of chunk(prices, CUSTOM_SECURITY_LIMITS.maxPricesPerRequest)) {
        await saveCustomSecurityPrices({ id, prices: part });
      }
    },
    ...REFRESH_PORTFOLIO_STATE,
    successKey: 'dialogs.customInvestment.notifications.pricesSaved',
    errorKey: 'dialogs.customInvestment.notifications.pricesSaveFailed',
  });

export const useDeleteCustomSecurityPrice = () =>
  useInvalidatingMutation({
    mutationFn: deleteCustomSecurityPrice,
    ...REFRESH_PORTFOLIO_STATE,
    successKey: 'dialogs.customInvestment.notifications.priceDeleted',
    errorKey: 'dialogs.customInvestment.notifications.priceDeleteFailed',
  });
