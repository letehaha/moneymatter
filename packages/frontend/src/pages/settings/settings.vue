<template>
  <div
    ref="containerRef"
    :class="
      cn(
        'flex flex-col gap-6 p-4 sm:flex-row md:px-6',
        isMobileView
          ? 'min-h-[calc(100dvh-var(--header-height)-var(--bottom-navbar-height))]'
          : 'min-h-[calc(100dvh-var(--header-height))]',
        (isOnChildRoute || !isCompactLayout) && 'pt-4',
      )
    "
  >
    <!-- Sidebar (wide: always visible, compact: only on root) -->
    <div
      v-if="!isOnChildRoute || !isCompactLayout"
      :class="
        cn(
          'flex shrink-0 flex-col gap-3',
          isCompactLayout ? 'w-full' : 'sticky top-[calc(var(--header-height)+1rem)] self-start',
        )
      "
      :style="isCompactLayout ? undefined : { width: `${navWidth}px` }"
    >
      <ResizeHandle
        v-if="!isCompactLayout"
        edge="right"
        :label="$t('settings.navigation.resize')"
        @start="startResize"
        @reset="resetWidth"
      />

      <div @keydown="handleSearchKeydown">
        <InputField
          ref="searchInputRef"
          v-model="searchQuery"
          size="sm"
          :placeholder="$t('settings.search.placeholder')"
          :aria-label="$t('settings.search.placeholder')"
          trailing-icon-css-class="px-1"
        >
          <template #iconLeading>
            <SearchIcon class="text-muted-foreground size-4" />
          </template>
          <template v-if="searchQuery" #iconTrailing>
            <DesktopOnlyTooltip :content="$t('common.actions.clear')">
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                class="text-muted-foreground hover:text-foreground size-7"
                :aria-label="$t('common.actions.clear')"
                @click="clearSearch"
              >
                <XIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
          </template>
          <template v-else-if="!isTouch" #iconTrailing>
            <kbd class="text-muted-foreground mr-2 rounded border px-1.5 font-sans text-xs" aria-hidden="true">/</kbd>
          </template>
        </InputField>
      </div>

      <SettingsSearchResults
        v-if="isCompactLayout && isSearching"
        :query="searchQuery"
        :terms="terms"
        :results="results"
        :active-index="activeIndex"
        :show-keyboard-hints="showKeyboardHints"
        @select="clearSearch"
        @clear="clearSearch"
      />

      <nav
        v-else
        :aria-label="$t('settings.navigation.label')"
        class="border-border bg-card dark:bg-card/50 shadow-card rounded-lg border backdrop-blur-sm dark:shadow-none"
      >
        <ScrollArea :class="navMaxHeight" :viewport-class="cn('p-2', navMaxHeight)">
          <div ref="navListRef" class="relative isolate -m-1 flex flex-col gap-4 overflow-hidden p-1">
            <div v-bind="indicator" />

            <div v-for="group in groups" :key="group.key" class="flex flex-col gap-1">
              <div class="text-muted-foreground px-3 pt-1 text-xs font-semibold tracking-wider uppercase">
                {{ $t(group.labelKey) }}
              </div>
              <ul class="flex flex-col gap-1">
                <li v-for="page in group.pages" :key="page.name">
                  <router-link
                    :to="{ name: page.routeName }"
                    :class="
                      cn(
                        'group text-foreground dark:text-muted-foreground flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors',
                        'hover:bg-hover hover:text-foreground',
                        '[&.router-link-active]:text-foreground [&.router-link-active]:hover:bg-transparent',
                        isCompactLayout && 'md:gap-4 md:text-base',
                      )
                    "
                    @click="clearSearch"
                  >
                    <component
                      :is="page.icon"
                      :class="
                        cn(
                          'group-[.router-link-active]:text-primary-text size-4 shrink-0',
                          isCompactLayout && 'md:size-5',
                        )
                      "
                    />
                    <span class="min-w-0 truncate">{{ $t(page.labelKey) }}</span>
                    <NewBadge v-if="page.badgeSince" :since="page.badgeSince" :ttl-days="page.badgeTtlDays" />
                    <ChevronRightIcon v-if="isCompactLayout" class="text-muted-foreground ml-auto size-4" />
                  </router-link>
                </li>
              </ul>
            </div>

            <div class="border-border border-t pt-2">
              <a
                :href="config.docsUrl"
                target="_blank"
                rel="noopener noreferrer"
                :class="
                  cn(
                    'text-foreground dark:text-muted-foreground flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap transition-colors',
                    'hover:bg-hover hover:text-foreground',
                    isCompactLayout && 'md:gap-4 md:text-base',
                  )
                "
              >
                <BookOpenIcon :class="cn('size-4 shrink-0', isCompactLayout && 'md:size-5')" />
                <span class="min-w-0 truncate">{{ $t('navigation.helpAndDocs') }}</span>
                <ExternalLinkIcon class="text-muted-foreground ml-auto size-3" />
              </a>
            </div>
          </div>
        </ScrollArea>
      </nav>
    </div>

    <!-- Content (wide: always visible, compact: only on child routes) -->
    <div v-if="isOnChildRoute || !isCompactLayout" class="min-w-0 flex-1">
      <SettingsSearchResults
        v-if="isSearching && !isCompactLayout"
        :query="searchQuery"
        :terms="terms"
        :results="results"
        :active-index="activeIndex"
        :show-keyboard-hints="showKeyboardHints"
        @select="clearSearch"
        @clear="clearSearch"
      />

      <div v-show="!isSearching || isCompactLayout">
        <router-view />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { config } from '@/common/config';
import { isEditableTarget } from '@/common/utils/clipboard-images';
import NewBadge from '@/components/common/new-badge.vue';
import ResizeHandle from '@/components/common/resize-handle.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { SUB_NAV_WIDTH, useResizableWidth } from '@/composable/use-resizable-width';
import { useSlidingIndicator } from '@/composable/use-sliding-indicator';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes';
import { useUserStore } from '@/stores';
import { BookOpenIcon, ChevronRightIcon, ExternalLinkIcon, SearchIcon, XIcon } from '@lucide/vue';
import { onKeyStroke, useElementSize, useMediaQuery } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, provide, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';

import SettingsSearchResults from './search/settings-search-results.vue';
import { useSettingHighlight } from './search/use-setting-highlight';
import { useSettingsSearch } from './search/use-settings-search';
import { SETTINGS_BACK_LINK, SETTINGS_GROUPS, SETTINGS_PAGES } from './settings-pages';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { user, canSeeBilling } = storeToRefs(useUserStore());

const containerRef = ref<HTMLElement | null>(null);
const { width: containerWidth } = useElementSize(containerRef);

const isMobileView = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile, {
  wait: 50,
});

const COMPACT_LAYOUT_MAX_WIDTH = 920;
const isCompactLayout = computed(() => containerWidth.value < COMPACT_LAYOUT_MAX_WIDTH);
provide(
  SETTINGS_BACK_LINK,
  computed(() =>
    isCompactLayout.value ? { to: { name: ROUTES_NAMES.settings }, label: t('settings.backToSettings') } : null,
  ),
);
// The search field (h-9) and its gap sit above the nav, so the nav gets that much less height.
const navMaxHeight = computed(() =>
  isCompactLayout.value ? '' : 'max-h-[calc(100dvh-var(--header-height)-2rem-3rem)]',
);
const {
  width: navWidth,
  startResize,
  resetWidth,
} = useResizableWidth({
  storageKey: 'settings-sidebar-width',
  ...SUB_NAV_WIDTH,
  edge: 'right',
});

const navListRef = ref<HTMLElement | null>(null);
const { indicator } = useSlidingIndicator({
  containerRef: navListRef,
  activeSelector: '.router-link-active',
  activeKey: () => route.name,
});
const isAdmin = computed(() => user.value?.isAdmin ?? false);

const isOnChildRoute = computed(() => route.name !== ROUTES_NAMES.settings);

// On wide layout, open Appearance when landing on the settings root.
watch(
  [isCompactLayout, () => route.name],
  ([compact, routeName]) => {
    if (!compact && routeName === ROUTES_NAMES.settings) {
      router.replace({ name: ROUTES_NAMES.settingsAppearance });
    }
  },
  { immediate: true },
);

const visiblePages = computed(() =>
  SETTINGS_PAGES.filter(
    (page) =>
      (page.requires !== 'billing' || canSeeBilling.value) &&
      (page.requires !== 'admin' || isAdmin.value) &&
      (page.requires !== 'bankLinking' || !config.isBankLinkingDisabled),
  ),
);

const groups = computed(() =>
  SETTINGS_GROUPS.map((group) => ({
    ...group,
    pages: visiblePages.value.filter((page) => page.group === group.key),
  })).filter((group) => group.pages.length > 0),
);

const searchQuery = ref('');
const isSearching = computed(() => searchQuery.value.trim().length > 0);
const activeIndex = ref(0);
const { results, terms } = useSettingsSearch({ query: searchQuery, pages: visiblePages });

watch(searchQuery, () => {
  activeIndex.value = 0;
});

const clearSearch = () => {
  searchQuery.value = '';
};

// Picking another page from the nav (or a result) ends the search.
watch(() => route.name, clearSearch);

const searchInputRef = ref<InstanceType<typeof InputField> | null>(null);
const isTouch = useMediaQuery('(pointer: coarse)');
const showKeyboardHints = computed(() => !isTouch.value && !isCompactLayout.value);

onKeyStroke('/', (event) => {
  if (isEditableTarget({ target: event.target }) || !searchInputRef.value) return;
  event.preventDefault();
  searchInputRef.value.focus();
});

// On the wrapper: InputField also binds listeners to its root, so one on the field fires twice.
const handleSearchKeydown = (event: KeyboardEvent) => {
  if (!(event.target instanceof HTMLInputElement) || event.isComposing) return;
  if (event.key === 'Escape') {
    clearSearch();
    return;
  }
  if (!showKeyboardHints.value || !results.value.length) return;

  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    activeIndex.value = (activeIndex.value + step + results.value.length) % results.value.length;
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const result = results.value[activeIndex.value];
    if (!result) return;
    router.push(result.item.to);
    clearSearch();
  }
};

useSettingHighlight();
</script>
