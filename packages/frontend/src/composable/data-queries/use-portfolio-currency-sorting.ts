import { useFormatCurrency } from '@/composable';
import { usePortfolioBalances } from '@/composable/data-queries/portfolio-balances';
import { useCurrenciesStore } from '@/stores';
import type { UserCurrencyModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { type MaybeRefOrGetter, computed } from 'vue';

/**
 * Provides portfolio-aware currency sorting and labeling.
 *
 * Fetches portfolio balances and uses them to:
 * - sort the user's currencies (non-zero balances first, descending, then alphabetically)
 * - format the available cash balance shown next to each currency
 */
export const usePortfolioCurrencySorting = (portfolioId: MaybeRefOrGetter<string>) => {
  const { currencies } = storeToRefs(useCurrenciesStore());
  const { formatAmountByCurrencyCode } = useFormatCurrency();
  const { data: portfolioBalances } = usePortfolioBalances(portfolioId);

  const balancesByCurrency = computed(() => {
    const map = new Map<string, number>();
    if (portfolioBalances.value) {
      for (const balance of portfolioBalances.value) {
        map.set(balance.currencyCode, Number(balance.availableCash));
      }
    }
    return map;
  });

  const sortedCurrencies = computed(() => {
    const list = (currencies.value || []).filter((c) => !c.currency?.isCustom);
    return list.sort((a, b) => {
      const balA = balancesByCurrency.value.get(a.currencyCode) ?? 0;
      const balB = balancesByCurrency.value.get(b.currencyCode) ?? 0;
      if (balA !== 0 && balB !== 0) return balB - balA;
      if (balA !== 0) return -1;
      if (balB !== 0) return 1;
      return a.currencyCode.localeCompare(b.currencyCode);
    });
  });

  const currencyOptions = computed(() =>
    sortedCurrencies.value.map((c) => ({ code: c.currencyCode, currency: c.currency?.currency })),
  );

  const findCurrency = ({ code }: { code: string | null }): UserCurrencyModel | null =>
    sortedCurrencies.value.find((c) => c.currencyCode === code) ?? null;

  const formatBalance = ({ code }: { code: string }): string | null => {
    const balance = balancesByCurrency.value.get(code);
    if (!balance) return null;
    return formatAmountByCurrencyCode({ amount: balance, currencyCode: code });
  };

  return {
    balancesByCurrency,
    currencyOptions,
    findCurrency,
    formatBalance,
  };
};
