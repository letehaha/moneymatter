<script setup lang="ts">
import { getServiceLogoUrl } from '@/common/utils/logo-url';
import AsyncLogo from '@/components/common/async-logo.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import {
  type BrandLogoSearchResult,
  LOGO_SEARCH_MIN_QUERY_LENGTH,
  useSearchBrandLogo,
} from '@/composable/data-queries/brand-logos';
import { cn } from '@/lib/utils';
import { AlertCircleIcon, SearchIcon } from '@lucide/vue';
import { refDebounced } from '@vueuse/core';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

const query = defineModel<string>('query', { required: true });
const domain = defineModel<string | null>('domain', { required: true });

const emit = defineEmits<{
  (e: 'use-letters'): void;
}>();

const { t } = useI18n({ useScope: 'global' });

// One request per word instead of one per keystroke.
const SEARCH_DEBOUNCE_MS = 300;
const SKELETON_CARD_COUNT = 6;
// logo.dev returns a monogram for any domain, so a bare domain is always pickable even when search misses it.
const DOMAIN_SHAPE = /^[^\s/]+\.[^\s/]+$/;

const debounced = refDebounced(query, SEARCH_DEBOUNCE_MS);
const trimmedQuery = computed(() => query.value.trim());
const debouncedQuery = computed(() => debounced.value.trim());
const isTyping = computed(() => trimmedQuery.value !== debouncedQuery.value);

const { results: brandResults, isFetching, isError } = useSearchBrandLogo({ q: debouncedQuery });

const syntheticDomainResult = computed<BrandLogoSearchResult | null>(() => {
  const q = trimmedQuery.value;
  if (!DOMAIN_SHAPE.test(q)) return null;
  return {
    name: t('common.logo.useDomainDirectly', { domain: q }),
    domain: q,
    logoUrl: getServiceLogoUrl({ domain: q }),
  };
});

const displayedResults = computed<BrandLogoSearchResult[]>(() => {
  const synthetic = syntheticDomainResult.value;
  if (!synthetic) return brandResults.value;
  return [synthetic, ...brandResults.value.filter((result) => result.domain !== synthetic.domain)];
});

const hasResults = computed(() => displayedResults.value.length > 0);
const isSearching = computed(
  () => trimmedQuery.value.length >= LOGO_SEARCH_MIN_QUERY_LENGTH && (isTyping.value || isFetching.value),
);
const showTypePrompt = computed(
  () => !syntheticDomainResult.value && trimmedQuery.value.length < LOGO_SEARCH_MIN_QUERY_LENGTH,
);
// Skeleton only on the first search; refetches keep existing cards visible.
const showSkeleton = computed(() => isSearching.value && !hasResults.value);
// Checked before showNoResults so a failed query does not claim that no brand matched.
const showError = computed(() => isError.value && !isSearching.value && !hasResults.value);
const showNoResults = computed(
  () => !isError.value && !isSearching.value && !showTypePrompt.value && !hasResults.value,
);

function selectAllOnFocus(event: FocusEvent) {
  (event.target as HTMLInputElement).select();
}
</script>

<template>
  <div class="@container flex min-h-0 flex-1 flex-col">
    <div class="shrink-0 px-6 pt-5 pb-4">
      <InputField
        v-model="query"
        size="sm"
        :placeholder="$t('common.logo.searchPlaceholder')"
        data-test="logo-search-input"
        @focus="selectAllOnFocus"
      >
        <template #iconLeading><SearchIcon class="text-muted-foreground size-4" /></template>
      </InputField>
    </div>

    <ScrollArea class="min-h-0 flex-1" viewport-class="px-6 pb-5">
      <div v-if="showTypePrompt" class="text-muted-foreground flex flex-col items-center gap-3 px-4 py-6 text-center">
        <SearchIcon class="size-10 opacity-60" />
        <p class="text-sm">{{ $t('common.logo.searchHint') }}</p>
      </div>

      <div v-else-if="showSkeleton" class="grid grid-cols-1 gap-2 @sm:grid-cols-2">
        <div
          v-for="card in SKELETON_CARD_COUNT"
          :key="card"
          class="border-border flex items-center gap-3 rounded-lg border px-3 py-2.5"
        >
          <div class="bg-muted size-10 shrink-0 animate-pulse rounded-lg" />
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <div class="bg-muted h-3 w-2/5 animate-pulse rounded" />
            <div class="bg-muted h-2.5 w-3/5 animate-pulse rounded" />
          </div>
        </div>
      </div>

      <div v-else-if="showError" class="text-muted-foreground flex flex-col items-center gap-3 px-4 py-6 text-center">
        <AlertCircleIcon class="text-destructive-text size-10 opacity-60" />
        <p class="text-sm">{{ $t('common.logo.searchError') }}</p>
      </div>

      <div
        v-else-if="showNoResults"
        class="text-muted-foreground flex flex-col items-center gap-3 px-4 py-6 text-center"
      >
        <SearchIcon class="size-10 opacity-60" />
        <p class="text-sm">{{ $t('common.logo.noResults') }}</p>
        <Button type="button" variant="link" size="sm" data-test="logo-no-results-letters" @click="emit('use-letters')">
          {{ $t('common.logo.noResultsLettersHint') }}
        </Button>
      </div>

      <div v-else class="grid grid-cols-1 gap-2 @sm:grid-cols-2" role="listbox">
        <Button
          v-for="result in displayedResults"
          :key="result.domain"
          type="button"
          variant="ghost"
          role="option"
          :aria-selected="result.domain === domain"
          :class="
            cn(
              'border-border h-auto w-full justify-start gap-3 rounded-lg border px-3 py-2.5 text-left',
              result.domain === domain && 'border-foreground bg-accent hover:bg-accent',
            )
          "
          @click="domain = result.domain"
        >
          <AsyncLogo :url="result.logoUrl" :alt="result.name" class="size-10 shrink-0 rounded-lg" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm font-medium">{{ result.name }}</p>
            <p class="text-muted-foreground truncate text-xs">{{ result.domain }}</p>
          </div>
        </Button>
      </div>
    </ScrollArea>
  </div>
</template>
