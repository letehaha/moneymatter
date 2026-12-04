import { loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { isValuation } from '@/common/utils/valuation-dates';
import {
  SORT_DIRECTIONS,
  TRANSACTION_SORT_FIELD,
  TRANSACTION_TRANSFER_NATURE,
  type TransactionModel,
} from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { type MaybeRefOrGetter, computed, toValue } from 'vue';

/** The transactions endpoint's largest page. */
export const VALUATIONS_PAGE_SIZE = 1000;

export const loadAllValuations = async ({ accountId }: { accountId: string }) => {
  const valuations: TransactionModel[] = [];
  for (let offset = 0; ; offset += VALUATIONS_PAGE_SIZE) {
    const page = await loadTransactions({
      accountIds: [accountId],
      transferNatures: [TRANSACTION_TRANSFER_NATURE.transfer_out_wallet],
      sortBy: TRANSACTION_SORT_FIELD.time,
      order: SORT_DIRECTIONS.asc,
      limit: VALUATIONS_PAGE_SIZE,
      offset,
    });
    valuations.push(...page.filter((transaction) => isValuation({ transaction })));
    if (page.length < VALUATIONS_PAGE_SIZE) return valuations;
  }
};

/** Every valuation of a value-tracked account, oldest first. */
export const useAccountValuations = ({
  accountId,
  enabled,
}: {
  accountId: MaybeRefOrGetter<string>;
  enabled?: MaybeRefOrGetter<boolean>;
}) => {
  const query = useQuery({
    queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.accountValuations, toValue(accountId)]),
    queryFn: () => loadAllValuations({ accountId: toValue(accountId) }),
    enabled: computed(() => toValue(enabled) ?? true),
  });

  const valuations = computed<TransactionModel[]>(() => query.data.value ?? []);

  return { ...query, valuations };
};
