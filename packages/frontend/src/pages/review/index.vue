<script setup lang="ts">
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import ResizeHandle from '@/components/common/resize-handle.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Card } from '@/components/lib/ui/card';
import { Checkbox } from '@/components/lib/ui/checkbox';
import { type PillTabItem, PillTabs } from '@/components/lib/ui/pill-tabs';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import TransactionDetailsModal from '@/components/transactions-list/transaction-details-modal.vue';
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
import { useManageTransactionDialog } from '@/components/transactions-list/use-manage-transaction-dialog';
import ErrorState from '@/components/widgets/components/error-state.vue';
import { useDismissReviewItems, useReviewEntries, useReviewSummary } from '@/composable/data-queries/review';
import { useShiftMultiSelect } from '@/composable/shift-multi-select';
import { useRequiredReviewTags } from '@/composable/use-required-review-tags';
import { useResizableWidth } from '@/composable/use-resizable-width';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { cn } from '@/lib/utils';
import { SETTING_QUERY_PARAM } from '@/pages/settings/search/use-settings-search';
import { ROUTES_NAMES } from '@/routes/constants';
import { CheckCheckIcon, SettingsIcon } from '@lucide/vue';
import { useIsMutating } from '@tanstack/vue-query';
import { createReusableTemplate, useIntersectionObserver } from '@vueuse/core';
import { computed, defineAsyncComponent, nextTick, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import ReviewListItem from './components/review-list-item.vue';
import ReviewPayeePanel from './components/review-payee-panel.vue';
import ReviewTransactionPanel from './components/review-transaction-panel.vue';
import { getReviewEntryId } from './review-questions';
import { REVIEW_TYPE_META, REVIEW_TYPES } from './review-types';

const ManageTransactionDialogContent = defineAsyncComponent(
  () => import('@/components/dialogs/manage-transaction/dialog-content.vue'),
);

const SKELETON_ROW_COUNT = 6;
const LIST_WIDTH = { minWidth: 300, maxWidth: 560, defaultWidth: 360 } as const;
const ALL_TAB = 'all';

const [UsePanelTemplate, PanelContent] = createReusableTemplate();

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const isSinglePanel = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiDesktop - 1);
const {
  width: listWidth,
  startResize,
  resetWidth,
} = useResizableWidth({ storageKey: 'review-list-width', ...LIST_WIDTH, edge: 'right' });

const activeType = computed(() => REVIEW_TYPES.find((type) => type === route.query.type));

const { data: summary, isPending: isSummaryPending } = useReviewSummary();
const { data, isPending, isError, refetch, hasNextPage, isFetching, isFetchingNextPage, fetchNextPage } =
  useReviewEntries({
    type: activeType,
  });
const entries = computed(() => data.value?.pages.flat() ?? []);

const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([observed]) => {
  if (observed?.isIntersecting) void fetchNextPage();
});

const tabs = computed<PillTabItem[]>(() => [
  { value: ALL_TAB, label: t('review.tabs.all'), count: summary.value?.total },
  ...REVIEW_TYPES.map((type) => ({
    value: type,
    label: t(REVIEW_TYPE_META[type].labelKey),
    count: summary.value?.byType[type],
    icon: REVIEW_TYPE_META[type].icon,
    iconClass: cn('size-5 rounded-full p-1 align-[-5px] text-white', REVIEW_TYPE_META[type].colorClass),
    labelClass: type === activeType.value ? undefined : '@max-[60rem]/review:sr-only',
  })).filter(({ value, count }) => count !== 0 || value === activeType.value),
]);

const requiredTags = useRequiredReviewTags();

const { isDialogVisible, dialogProps, handleRecordClick, closeDialog } = useManageTransactionDialog();

const activeId = ref<string>();
const isPanelOpen = ref(false);
const panelRef = ref<HTMLElement | null>(null);
let activeIndex = 0;
const activeEntry = computed(() => entries.value.find((entry) => getReviewEntryId({ entry }) === activeId.value));
const openEntry = ({ id, index }: { id: string; index: number }) => {
  activeId.value = id;
  activeIndex = index;
  isPanelOpen.value = true;
};

// The open item is tracked by id, so a refresh never swaps it. Once it leaves the list, the next one opens.
watch(
  entries,
  (list) => {
    const previousId = activeId.value;
    const index = list.findIndex((entry) => getReviewEntryId({ entry }) === activeId.value);
    activeIndex = index === -1 ? Math.max(0, Math.min(activeIndex, list.length - 1)) : index;
    const next = list[activeIndex];
    activeId.value = next && getReviewEntryId({ entry: next });
    if (!next) isPanelOpen.value = false;
    // The pressed button goes away with its item, which drops keyboard focus to the page.
    if (previousId && previousId !== activeId.value) {
      void nextTick(() => {
        if (document.activeElement === document.body) panelRef.value?.focus({ preventScroll: true });
      });
    }
  },
  { immediate: true },
);

const listButtonSize = computed(() => (isSinglePanel.value ? 'default' : 'xs'));
const isSelecting = ref(false);
const selectedIds = reactive(new Set<string>());
const { handleSelection, resetSelection } = useShiftMultiSelect(selectedIds);
const selectedEntries = computed(() => entries.value.filter((entry) => selectedIds.has(getReviewEntryId({ entry }))));
const selectedCount = computed(() => selectedEntries.value.length);
const isAllSelected = computed(() => selectedCount.value === entries.value.length);
const toggleAll = () => {
  const ids = isAllSelected.value ? [] : entries.value.map((entry) => getReviewEntryId({ entry }));
  resetSelection();
  ids.forEach((id) => selectedIds.add(id));
};
const stopSelecting = () => {
  isSelecting.value = false;
  resetSelection();
};

const setTab = (value: string) => {
  activeIndex = 0;
  stopSelecting();
  void router.replace({ query: { ...route.query, type: value === ALL_TAB ? undefined : value } });
};

// A tab the user has just cleared would claim there is nothing to review while other tabs still have items.
watch([entries, summary, isSummaryPending, isPending, isError], () => {
  const isTabEmpty = !isPending.value && !isError.value && !entries.value.length;
  if (activeType.value && isTabEmpty && !isSummaryPending.value && summary.value?.total !== 0) setTab(ALL_TAB);
});

// Leaving an item while it is being saved would hide the question a save can end with.
const mutationCount = useIsMutating({ mutationKey: VUE_QUERY_CACHE_KEYS.review });
const isSaving = computed(() => mutationCount.value > 0);

const dismiss = useDismissReviewItems();
// Inside a tab only that tab's questions go, the way "Skip all" does it.
const skipSelected = () =>
  dismiss.mutate(
    {
      itemIds: selectedEntries.value
        .flatMap((entry) => entry.items)
        .filter((item) => !activeType.value || item.type === activeType.value)
        .map((item) => item.id),
    },
    { onSuccess: stopSelecting },
  );

const isSkipAllOpen = ref(false);
const confirmSkipAll = () =>
  dismiss.mutate({ all: true, type: activeType.value }, { onSuccess: () => (isSkipAllOpen.value = false) });
</script>

<template>
  <div
    :class="
      cn(
        'flex w-full max-w-7xl flex-col gap-4 p-4 md:p-6',
        !isSinglePanel && 'h-[calc(100dvh-var(--header-height))] overflow-hidden',
      )
    "
  >
    <UsePanelTemplate>
      <ReviewPayeePanel
        v-if="activeEntry?.kind === 'payee'"
        :key="activeId"
        :entry="activeEntry"
        :is-overlay="isSinglePanel"
      />
      <ReviewTransactionPanel
        v-else-if="activeEntry"
        :key="activeId"
        :entry="activeEntry"
        :required-tags="requiredTags"
        :is-overlay="isSinglePanel"
        @open="handleRecordClick"
      />
    </UsePanelTemplate>

    <header class="@container/header flex shrink-0 items-center justify-between gap-3">
      <h1 class="text-2xl font-bold tracking-tight">{{ $t('review.title') }}</h1>
      <Button as-child variant="secondary" size="sm" class="shrink-0" :aria-label="$t('review.settings')">
        <RouterLink :to="{ name: ROUTES_NAMES.settingsTransactions, query: { [SETTING_QUERY_PARAM]: 'review' } }">
          <SettingsIcon class="size-4" />
          <span class="hidden @xl/header:inline">{{ $t('review.settings') }}</span>
        </RouterLink>
      </Button>
    </header>

    <!-- `clip`, unlike `hidden`, lets the bulk action bar stick to the bottom of the page. -->
    <Card class="@container/review flex min-h-0 flex-1 flex-col overflow-clip">
      <div
        v-if="isSummaryPending || isPending || tabs.length > 1 || entries.length"
        :inert="isSaving"
        class="flex shrink-0 border-b px-3 py-2.5"
      >
        <div v-if="isSummaryPending" class="bg-muted h-10.5 w-80 max-w-full animate-pulse rounded-md" />
        <PillTabs v-else :items="tabs" :model-value="activeType ?? ALL_TAB" @update:model-value="setTab" />
      </div>

      <ErrorState v-if="isError && !entries.length" :message="$t('review.errors.load')" @retry="refetch()" />

      <div
        v-else-if="!isPending && !entries.length"
        class="flex flex-1 flex-col items-center justify-center px-4 py-12 text-center"
      >
        <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
          <CheckCheckIcon class="text-muted-foreground size-6" />
        </div>
        <h3 class="mb-2 text-lg font-semibold">{{ $t('review.empty.title') }}</h3>
        <p class="text-muted-foreground max-w-md text-sm">{{ $t('review.empty.description') }}</p>
      </div>

      <div v-else class="flex min-h-0 flex-1 overflow-clip">
        <div
          :inert="isSaving"
          :class="cn('relative flex w-full shrink-0 flex-col', !isSinglePanel && 'max-w-[55%] border-r')"
          :style="isSinglePanel ? undefined : { width: `${listWidth}px` }"
        >
          <div class="bg-table-header flex shrink-0 items-center justify-between gap-3 border-b px-3 py-2">
            <template v-if="isSelecting">
              <label class="flex min-w-0 cursor-pointer items-center gap-3 pl-2 text-sm font-medium">
                <span class="flex w-8 shrink-0 justify-center">
                  <Checkbox
                    :model-value="isAllSelected || (selectedCount > 0 && 'indeterminate')"
                    @update:model-value="toggleAll"
                  />
                </span>
                {{ $t('transactions.bulkEdit.selectAll') }}
              </label>
              <Button variant="secondary" :size="listButtonSize" @click="stopSelecting">
                {{ $t('common.actions.cancel') }}
              </Button>
            </template>
            <template v-else>
              <Button
                variant="secondary"
                :size="listButtonSize"
                :disabled="!entries.length"
                @click="isSelecting = true"
              >
                {{ $t('review.select') }}
              </Button>
              <Button
                variant="secondary"
                :size="listButtonSize"
                :disabled="!entries.length"
                @click="isSkipAllOpen = true"
              >
                {{ $t('review.skipAll') }}
              </Button>
            </template>
          </div>

          <component :is="isSinglePanel ? 'div' : ScrollArea" class="min-h-0 flex-1">
            <div class="grid grid-cols-1 gap-0.5 p-2">
              <template v-if="isPending">
                <TransactionRecordSkeleton v-for="index in SKELETON_ROW_COUNT" :key="index" class="h-14" />
              </template>
              <ReviewListItem
                v-for="(entry, index) in entries"
                :key="getReviewEntryId({ entry })"
                :entry="entry"
                :is-active="!isSinglePanel && !isSelecting && getReviewEntryId({ entry }) === activeId"
                :is-selecting="isSelecting"
                :is-selected="selectedIds.has(getReviewEntryId({ entry }))"
                @open="openEntry({ id: getReviewEntryId({ entry }), index })"
                @select="
                  (value) =>
                    handleSelection(value, getReviewEntryId({ entry }), index, entries, (item) =>
                      getReviewEntryId({ entry: item }),
                    )
                "
              />
              <Callout v-if="isError" variant="destructive" role="alert">
                <div class="flex flex-wrap items-center gap-3">
                  {{ $t('review.errors.load') }}
                  <Button variant="outline" size="xs" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
                </div>
              </Callout>
              <TransactionRecordSkeleton v-else-if="isFetchingNextPage" class="h-14" />
              <!-- Mounted anew after each page, so it fires again while the list doesn't fill the screen. -->
              <div v-else-if="hasNextPage && !isFetching" ref="sentinelRef" class="h-px" />
            </div>
          </component>

          <div v-if="isSelecting" class="bg-card sticky bottom-0 shrink-0 border-t p-3">
            <Button
              variant="secondary"
              class="w-full"
              :disabled="!selectedCount || dismiss.isPending.value"
              @click="skipSelected"
            >
              {{ $t('review.skipCount', { count: selectedCount }) }}
            </Button>
          </div>
          <ResizeHandle
            v-if="!isSinglePanel"
            edge="right"
            :label="$t('review.resizeList')"
            @start="startResize"
            @reset="resetWidth"
          />
        </div>

        <div
          v-if="!isSinglePanel"
          ref="panelRef"
          tabindex="-1"
          class="flex min-w-0 flex-1 flex-col overflow-hidden outline-none"
        >
          <div v-if="isSelecting" class="flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center">
            <p class="text-lg/6 font-semibold">
              {{ $t('transactions.bulkEdit.selectedCount', { count: selectedCount }) }}
            </p>
            <p class="text-muted-foreground text-sm">{{ $t('review.bulk.description') }}</p>
          </div>
          <PanelContent v-else />
        </div>
      </div>
    </Card>

    <ResponsiveDialog
      v-if="isSinglePanel"
      v-model:open="isPanelOpen"
      sr-only-header
      no-internal-scroll
      :dismissible="!isSaving"
      dialog-content-class="max-w-2xl p-0 overflow-hidden"
      drawer-content-class="px-0 pb-2"
    >
      <template #title>{{ $t('review.title') }}</template>
      <PanelContent />
    </ResponsiveDialog>

    <ResponsiveAlertDialog
      v-model:open="isSkipAllOpen"
      :confirm-label="$t('review.skipAll')"
      :confirm-disabled="dismiss.isPending.value"
      @confirm="confirmSkipAll"
    >
      <template #title>{{ $t('review.skipAllConfirm.title') }}</template>
      <template #description>{{ $t('review.skipAllConfirm.description') }}</template>
    </ResponsiveAlertDialog>

    <TransactionDetailsModal v-model:open="isDialogVisible" :mobile="isMobile">
      <ManageTransactionDialogContent v-bind="dialogProps" @close-modal="closeDialog" />
    </TransactionDetailsModal>
  </div>
</template>
