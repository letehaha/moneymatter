<template>
  <div class="flex max-w-3xl flex-col gap-3">
    <template v-if="results.length">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 class="text-muted-foreground text-sm font-medium wrap-anywhere" aria-live="polite">
          {{ $t('settings.search.resultsCount', { count: results.length, query: query.trim() }, results.length) }}
        </h2>
        <span v-if="showKeyboardHints" class="text-muted-foreground text-xs">
          {{ $t('settings.search.keyboardHint') }}
        </span>
      </div>

      <ul class="flex flex-col gap-2">
        <li v-for="(result, index) in results" :key="result.item.key">
          <RouterLink
            :id="searchResultOptionId({ index })"
            :to="result.item.to"
            :class="
              cn(
                'bg-card shadow-card flex scroll-mt-(--header-height) items-start gap-3 rounded-lg border px-4 py-3 transition-colors',
                'hover:bg-hover focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
                showKeyboardHints && index === activeIndex && 'border-primary',
              )
            "
            @click="emit('select')"
          >
            <span class="bg-muted text-muted-foreground flex size-7 shrink-0 items-center justify-center rounded-md">
              <component :is="result.item.icon" class="size-4" />
            </span>

            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="text-sm font-medium">
                <HighlightedText :text="result.item.label" :terms="terms" />
              </span>
              <span class="text-muted-foreground text-xs">{{ result.item.breadcrumb }}</span>
              <span
                v-if="result.matchedIn === 'description' && result.item.description"
                class="text-muted-foreground line-clamp-2 text-xs leading-relaxed"
              >
                <HighlightedText :text="excerptAroundMatch({ text: result.item.description, terms })" :terms="terms" />
              </span>
            </span>

            <CornerDownLeftIcon
              v-if="index === activeIndex && showKeyboardHints"
              class="text-muted-foreground mt-1.5 size-4 shrink-0"
              aria-hidden="true"
            />
          </RouterLink>
        </li>
      </ul>
    </template>

    <div v-else class="flex flex-col items-center py-12 text-center">
      <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
        <SearchXIcon class="text-muted-foreground size-6" />
      </div>
      <h2 class="mb-2 text-lg font-semibold wrap-anywhere" aria-live="polite">
        {{ $t('settings.search.empty.title', { query: query.trim() }) }}
      </h2>
      <p class="text-muted-foreground mb-4 max-w-md text-sm">{{ $t('settings.search.empty.description') }}</p>
      <div class="flex flex-wrap justify-center gap-2">
        <Button variant="outline" size="sm" @click="emit('clear')">{{ $t('settings.search.empty.clear') }}</Button>
        <Button variant="outline" size="sm" as="a" :href="config.docsUrl" target="_blank" rel="noopener noreferrer">
          {{ $t('settings.search.empty.openDocs') }}
          <ExternalLinkIcon class="size-4" />
        </Button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { config } from '@/common/config';
import { Button } from '@/components/lib/ui/button';
import { cn } from '@/lib/utils';
import { CornerDownLeftIcon, ExternalLinkIcon, SearchXIcon } from '@lucide/vue';
import { watch } from 'vue';

import HighlightedText from './highlighted-text.vue';
import { type SettingMatch, excerptAroundMatch } from './match-settings';
import { type SettingsSearchItem, searchResultOptionId } from './use-settings-search';

const props = defineProps<{
  query: string;
  terms: string[];
  results: SettingMatch<SettingsSearchItem>[];
  activeIndex: number;
  /** Arrow keys and Enter only help with a keyboard, so touch and narrow layouts skip the hints. */
  showKeyboardHints?: boolean;
}>();

const emit = defineEmits<{
  select: [];
  clear: [];
}>();

watch(
  () => props.activeIndex,
  (index) => {
    if (!props.showKeyboardHints) return;
    document.getElementById(searchResultOptionId({ index }))?.scrollIntoView({ block: 'nearest' });
  },
  { flush: 'post' },
);
</script>
