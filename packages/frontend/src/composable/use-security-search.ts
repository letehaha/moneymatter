import { searchSecurities } from '@/api/securities';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { useQuery } from '@tanstack/vue-query';
import { refDebounced } from '@vueuse/core';
import { type MaybeRefOrGetter, type Ref, computed, ref, toValue } from 'vue';

const SEARCH_DEBOUNCE_MS = 300;

/** Debounced provider search for a picker: it runs only while the picker is open and the term is not empty. */
export const useSecuritySearch = ({
  isOpen,
  portfolioId,
}: {
  isOpen: Ref<boolean>;
  portfolioId?: MaybeRefOrGetter<string | undefined>;
}) => {
  const searchTerm = ref('');
  const trimmedTerm = computed(() => searchTerm.value.trim());
  const debouncedTerm = refDebounced(trimmedTerm, SEARCH_DEBOUNCE_MS);

  const query = useQuery({
    queryKey: computed(
      () => [...VUE_QUERY_CACHE_KEYS.securitySearch, debouncedTerm.value, toValue(portfolioId)] as const,
    ),
    queryFn: () => searchSecurities({ query: debouncedTerm.value, portfolioId: toValue(portfolioId) }),
    enabled: () => isOpen.value && debouncedTerm.value.length >= 1,
  });

  return {
    searchTerm,
    trimmedTerm,
    results: computed(() => query.data.value ?? []),
    error: query.error,
    // Covers the debounce gap as well as the request, so a stale list never shows for a new term.
    isSearching: computed(
      () => !!trimmedTerm.value && (trimmedTerm.value !== debouncedTerm.value || query.isFetching.value),
    ),
  };
};
