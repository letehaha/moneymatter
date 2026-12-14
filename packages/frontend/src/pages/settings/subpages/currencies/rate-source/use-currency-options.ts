import { useCurrenciesStore } from '@/stores';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

/**
 * Currencies for the pickers of the rate-source editor. Every rate of a custom currency is
 * quoted in an ISO currency: a peg targets one the user holds, a synced source quotes in any.
 */
export const useCurrencyOptions = () => {
  const { currencies, isoCurrencies } = storeToRefs(useCurrenciesStore());

  const pegCurrencies = computed(() =>
    currencies.value
      .filter((item) => !item.currency?.isCustom)
      .map((item) => ({ code: item.currencyCode, currency: item.currency?.currency })),
  );

  return { pegCurrencies, isoCurrencies };
};
