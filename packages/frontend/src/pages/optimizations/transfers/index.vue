<script setup lang="ts">
import { bulkScanTransferRecommendations, dismissTransferSuggestion, linkTransactions } from '@/api/transactions';
import * as Dialog from '@/components/lib/ui/dialog';
import * as Drawer from '@/components/lib/ui/drawer';
import DocsLink from '@/components/common/docs-link.vue';
import ResizeHandle from '@/components/common/resize-handle.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { Card } from '@/components/lib/ui/card';
import { PillTabs, type PillTabItem } from '@/components/lib/ui/pill-tabs';
import { useAiSettings } from '@/composable/data-queries/ai-settings';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { SCROLL_AREA_IDS } from '@/components/lib/ui/scroll-area/types';
import { useScrollAreaContainer } from '@/composable/scroll-area-container';
import { useNotificationCenter } from '@/components/notification-center';
import { useManageTransactionDialog } from '@/components/transactions-list/use-manage-transaction-dialog';
import { cn } from '@/lib/utils';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const/vue-query';
import { useWindowBreakpoints } from '@/composable/window-breakpoints';
import { useResizableWidth } from '@/composable/use-resizable-width';
import { useVirtualizedInfiniteScroll } from '@/composable/virtualized-infinite-scroll';
import {
  AI_FEATURE,
  TRANSFER_SCORE_FILTERS,
  type BulkTransferScanItem,
  type TransactionModel,
  type TransferScoreFilter,
  type TransferSuggestionPair,
} from '@bt/shared/types';
import { useMutation, useQueryClient } from '@tanstack/vue-query';
import type { Period } from '@/composable/use-period-navigation';
import { endOfDay, endOfMonth, isValid, parseISO, startOfDay, startOfMonth, subMonths } from 'date-fns';
import { useRoute } from 'vue-router';
import { HistoryIcon, LinkIcon, SearchXIcon, SparklesIcon } from '@lucide/vue';
import { computed, defineAsyncComponent, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { createReusableTemplate, useLocalStorage, useResizeObserver } from '@vueuse/core';
import { ApiErrorResponseError, extractApiErrorMessage } from '@/js/errors';

import ExpenseListItem from './components/expense-list-item.vue';
import RejectedSuggestionsDialog from './components/rejected-suggestions-dialog.vue';
import { filterItemsByScore, removeLinkedPairs } from './components/scan-items';
import { useRejectedSuggestions } from './components/use-rejected-suggestions';
import ScanControls from './components/scan-controls.vue';
import SuggestionsPanel from './components/suggestions-panel.vue';

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const queryClient = useQueryClient();
const SINGLE_PANEL_BREAKPOINT = 1023;
const isSinglePanel = useWindowBreakpoints(SINGLE_PANEL_BREAKPOINT);

const ManageTransactionDialogContent = defineAsyncComponent(
  () => import('@/components/dialogs/manage-transaction/dialog-content.vue'),
);
const LoanPaymentDialog = defineAsyncComponent(() => import('@/pages/loans/components/loan-payment-dialog/index.vue'));

const [UseDialogTemplate, SlotContent] = createReusableTemplate();

const PAGE_SIZE = 20;

const route = useRoute();
const queryFrom = parseISO(String(route.query.from));
const queryTo = parseISO(String(route.query.to));
const hasQueryPeriod = isValid(queryFrom) && isValid(queryTo);

const period = ref<Period>(
  hasQueryPeriod
    ? { from: startOfDay(queryFrom), to: endOfDay(queryTo) }
    : { from: startOfMonth(subMonths(new Date(), 2)), to: endOfMonth(new Date()) },
);
const includeOutOfWallet = ref(false);
const aiReview = useLocalStorage('optimizations:transfers:ai-review', false);
// Automatic re-scans would spend the user's AI allowance behind their back, so only the Scan button runs one.
const lastScanUsedAi = ref(false);
const canAutoRescan = () => !lastScanUsedAi.value && !aiReview.value;

// Accumulated scan results across pages
const allItems = ref<BulkTransferScanItem[]>([]);
const totalCount = ref(0);
const scoreFilter = ref<TransferScoreFilter>('all');
const scoreCounts = ref<Record<TransferScoreFilter, number>>({ all: 0, high: 0, exact: 0 });
const exactPairs = ref<TransferSuggestionPair[]>([]);
// An AI scan returns every match at once, so its score filter runs here instead of costing another AI scan.
const visibleItems = computed(() =>
  filterItemsByScore({ items: allItems.value, minConfidence: TRANSFER_SCORE_FILTERS[scoreFilter.value] }),
);
const shownTotal = computed(() => (lastScanUsedAi.value ? visibleItems.value.length : totalCount.value));
const currentOffset = ref(0);
const isFetchingPage = ref(false);
// A newer scan supersedes older scans and page loads, so their late responses never overwrite its results.
let scanGeneration = 0;

const selectedItemIndex = ref<number>(0);
const suggestionsDialogOpen = ref(false);

const selectedItem = computed<BulkTransferScanItem | null>(() => visibleItems.value[selectedItemIndex.value] ?? null);

function clampSelection() {
  if (selectedItemIndex.value >= visibleItems.value.length) {
    selectedItemIndex.value = Math.max(0, visibleItems.value.length - 1);
  }
}

const hasScanned = ref(false);
const hasNextPage = computed(() => !lastScanUsedAi.value && allItems.value.length < totalCount.value);

// Manage transaction dialog
const {
  isDialogVisible,
  dialogProps,
  isCompactDialog,
  handleRecordClick,
  closeDialog,
  isLoanDialogVisible,
  loanDialogProps,
  closeLoanDialog,
} = useManageTransactionDialog();

// Re-scan when either edit dialog closes (user may have edited amount/date)
watch([isDialogVisible, isLoanDialogVisible], ([visible, loanVisible]) => {
  if (!visible && !loanVisible) rescanIfAllowed();
});

// Desktop scrolls the list inside its panel; single-panel scrolls the whole page.
const leftScrollAreaRef = ref<InstanceType<typeof ScrollArea> | null>(null);
const pageScrollContainer = useScrollAreaContainer(SCROLL_AREA_IDS.dashboard);
const leftPanelScrollElement = computed<HTMLElement | null>(() =>
  isSinglePanel.value
    ? (pageScrollContainer.value?.viewportElement ?? null)
    : ((leftScrollAreaRef.value?.viewportRef as { viewportElement?: HTMLElement } | null)?.viewportElement ?? null),
);
const pageRef = ref<HTMLElement | null>(null);
const listRef = ref<HTMLElement | null>(null);
const scrollMargin = ref(0);
const measureScrollMargin = () => {
  const el = listRef.value;
  const scrollEl = leftPanelScrollElement.value;
  scrollMargin.value =
    isSinglePanel.value && el && scrollEl
      ? el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop
      : 0;
};
watch([listRef, isSinglePanel], measureScrollMargin);
useResizeObserver(pageRef, measureScrollMargin);

const { virtualRows, totalSize } = useVirtualizedInfiniteScroll<BulkTransferScanItem>({
  items: visibleItems,
  hasNextPage,
  fetchNextPage: loadNextPage,
  isFetchingNextPage: isFetchingPage,
  parentRef: leftPanelScrollElement,
  scrollMargin,
  estimateSize: () => 52,
  overscan: 10,
  getItemKey: (index) => visibleItems.value[index]?.expense.id ?? index,
});

async function loadNextPage() {
  if (isFetchingPage.value) return;
  isFetchingPage.value = true;
  const generation = scanGeneration;

  try {
    const data = await bulkScanTransferRecommendations({
      from: period.value.from.toISOString(),
      to: period.value.to.toISOString(),
      includeOutOfWallet: includeOutOfWallet.value,
      minConfidence: TRANSFER_SCORE_FILTERS[scoreFilter.value],
      offset: currentOffset.value,
      limit: PAGE_SIZE,
    });
    if (generation !== scanGeneration) return;

    allItems.value = [...allItems.value, ...data.items];
    totalCount.value = data.total;
    currentOffset.value = allItems.value.length;
  } catch {
    if (generation !== scanGeneration) return;
    addErrorNotification(t('optimizations.transferSuggestions.notifications.loadError'));
  } finally {
    isFetchingPage.value = false;
  }
}

const WEAK_CONFIDENCE = 70;
const { getFeatureStatus } = useAiSettings();
const showAiRescanHint = computed(() => {
  if (lastScanUsedAi.value || !getFeatureStatus(AI_FEATURE.transferMatching)?.servedBy) return false;
  const weak = allItems.value.filter((item) => item.matches.every((m) => m.confidence < WEAK_CONFIDENCE)).length;
  return weak >= allItems.value.length / 4;
});

function rescanWithAi() {
  aiReview.value = true;
  scanFromScratch();
}

// Auto re-scans keep the stale list to avoid a flash; a user-started scan shows the loading state.
function scanFromScratch() {
  allItems.value = [];
  totalCount.value = 0;
  freshScan();
}

// Fresh scan (resets pagination)
const isScanning = ref(false);

async function freshScan({ withAi = aiReview.value }: { withAi?: boolean } = {}) {
  if (withAi && isScanning.value) return;
  const generation = ++scanGeneration;
  isScanning.value = true;

  try {
    const data = await bulkScanTransferRecommendations({
      from: period.value.from.toISOString(),
      to: period.value.to.toISOString(),
      includeOutOfWallet: includeOutOfWallet.value,
      aiReview: withAi,
      minConfidence: TRANSFER_SCORE_FILTERS[withAi ? 'all' : scoreFilter.value],
      offset: 0,
      limit: PAGE_SIZE,
    });
    if (generation !== scanGeneration) return;

    lastScanUsedAi.value = withAi;
    allItems.value = data.items;
    totalCount.value = data.total;
    scoreCounts.value = data.counts;
    exactPairs.value = data.exactPairs;
    currentOffset.value = data.items.length;
    selectedItemIndex.value = 0;
    hasScanned.value = true;
  } catch (error) {
    if (generation !== scanGeneration) return;
    addErrorNotification(
      (withAi && error instanceof ApiErrorResponseError && error.data.message) ||
        t('optimizations.transferSuggestions.notifications.scanError'),
    );
  } finally {
    if (generation === scanGeneration) isScanning.value = false;
  }
}

function rescanIfAllowed() {
  if (hasScanned.value && canAutoRescan()) freshScan();
}

if (hasQueryPeriod) freshScan();

// Link mutation
const linkMutation = useMutation({
  mutationFn: ({ expenseId, incomeId }: TransferSuggestionPair) => linkTransactions({ ids: [[expenseId, incomeId]] }),
  onMutate: async (pair) => {
    const previous = { items: [...allItems.value], total: totalCount.value, exactPairs: exactPairs.value };

    applyLinkedPairs({ pairs: [pair] });
    suggestionsDialogOpen.value = false;

    return { previous };
  },
  onSuccess: () => {
    addSuccessNotification(t('optimizations.transferSuggestions.notifications.linkSuccess'));

    // Background re-fetch to recalculate confidence scores
    rescanIfAllowed();
  },
  onError: (_err, _vars, context) => {
    if (context?.previous) {
      allItems.value = context.previous.items;
      totalCount.value = context.previous.total;
      exactPairs.value = context.previous.exactPairs;
      currentOffset.value = allItems.value.length;
    }
    addErrorNotification(t('optimizations.transferSuggestions.notifications.linkError'));
  },
  onSettled: () => {
    queryClient.invalidateQueries({
      queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange],
    });
  },
});

// Skip (dismiss) mutation
const skipMutation = useMutation({
  mutationFn: ({ expenseId, incomeId }: TransferSuggestionPair) =>
    dismissTransferSuggestion({ expenseTransactionId: expenseId, incomeTransactionId: incomeId }),
  onMutate: async ({ expenseId, incomeId }) => {
    const previous = { items: [...allItems.value], total: totalCount.value, exactPairs: exactPairs.value };
    exactPairs.value = exactPairs.value.filter((pair) => pair.expenseId !== expenseId || pair.incomeId !== incomeId);

    // Optimistic: remove the skipped match from the expense's matches
    allItems.value = allItems.value
      .map((item) => {
        if (item.expense.id !== expenseId) return item;
        return {
          ...item,
          matches: item.matches.filter((m) => m.transaction.id !== incomeId),
        };
      })
      .filter((item) => item.matches.length > 0);

    // If expense lost all matches, decrement total
    if (allItems.value.length < previous.items.length) {
      totalCount.value = Math.max(0, totalCount.value - 1);
    }
    currentOffset.value = allItems.value.length;
    clampSelection();

    return { previous };
  },
  onSuccess: () => {
    addSuccessNotification(t('optimizations.transferSuggestions.notifications.skipSuccess'));
  },
  onError: (_err, _vars, context) => {
    if (context?.previous) {
      allItems.value = context.previous.items;
      totalCount.value = context.previous.total;
      exactPairs.value = context.previous.exactPairs;
      currentOffset.value = allItems.value.length;
    }
    addErrorNotification(t('optimizations.transferSuggestions.notifications.skipError'));
  },
  onSettled: () => {
    queryClient.invalidateQueries({
      queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange],
    });
  },
});

function applyLinkedPairs({ pairs }: { pairs: TransferSuggestionPair[] }) {
  const countBefore = allItems.value.length;
  allItems.value = removeLinkedPairs({ items: allItems.value, pairs });
  totalCount.value = Math.max(0, totalCount.value - (countBefore - allItems.value.length));
  currentOffset.value = allItems.value.length;
  exactPairs.value = exactPairs.value.filter(
    (pair) => !pairs.some((linked) => linked.expenseId === pair.expenseId || linked.incomeId === pair.incomeId),
  );
  clampSelection();
}

const bulkLinkConfirmOpen = ref(false);
const bulkLinkMutation = useMutation({
  mutationFn: (pairs: TransferSuggestionPair[]) =>
    linkTransactions({ ids: pairs.map((pair) => [pair.expenseId, pair.incomeId]) }),
  onSuccess: (_data, pairs) => {
    addSuccessNotification(
      t('optimizations.transferSuggestions.bulkLink.success', { count: pairs.length }, pairs.length),
    );
    applyLinkedPairs({ pairs });
    rescanIfAllowed();
  },
  onError: (error) => {
    addErrorNotification(extractApiErrorMessage(error) || t('optimizations.transferSuggestions.bulkLink.error'));
    rescanIfAllowed();
  },
  onSettled: () => {
    bulkLinkConfirmOpen.value = false;
    queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] });
  },
});

const scoreFilterItems = computed<PillTabItem[]>(() =>
  (Object.keys(TRANSFER_SCORE_FILTERS) as TransferScoreFilter[]).map((filter) => ({
    value: filter,
    label: t(`optimizations.transferSuggestions.scoreFilter.${filter}`),
    count: scoreCounts.value[filter],
  })),
);

function handleScoreFilterChange(value: string) {
  scoreFilter.value = value as TransferScoreFilter;
  selectedItemIndex.value = 0;
  if (hasScanned.value && !lastScanUsedAi.value) freshScan({ withAi: false });
}

const rejectedDialogOpen = ref(false);
const { totalCount: rejectedTotal } = useRejectedSuggestions();

function handleRejectedLinked(pair: TransferSuggestionPair) {
  applyLinkedPairs({ pairs: [pair] });
  rescanIfAllowed();
}

const LIST_WIDTH = { minWidth: 260, maxWidth: 560, defaultWidth: 320 } as const;
const {
  width: listWidth,
  startResize: startListResize,
  resetWidth: resetListWidth,
} = useResizableWidth({ storageKey: 'optimizations-transfers-list-width', ...LIST_WIDTH, edge: 'right' });

function handleSelectExpense(index: number) {
  selectedItemIndex.value = index;
  if (isSinglePanel.value) {
    suggestionsDialogOpen.value = true;
  }
}

function handleLink(payload: TransferSuggestionPair) {
  linkMutation.mutate(payload);
}

function handleSkip(payload: TransferSuggestionPair) {
  skipMutation.mutate(payload);
}

function handleTransactionClick(tx: TransactionModel, oppositeTx: TransactionModel | undefined) {
  handleRecordClick([tx, oppositeTx]);
}
</script>

<template>
  <div
    ref="pageRef"
    :class="
      cn(
        'flex w-full max-w-7xl flex-col gap-4 p-4 md:p-6',
        !isSinglePanel && 'h-[calc(100dvh-var(--header-height))] overflow-hidden',
      )
    "
  >
    <header class="flex shrink-0 flex-wrap items-end justify-between gap-3">
      <div class="grid min-w-0 gap-1">
        <p class="text-muted-foreground text-xs font-bold tracking-widest uppercase">{{ $t('optimizations.title') }}</p>
        <h1 class="text-2xl font-bold tracking-tight">
          {{ $t('optimizations.cards.transfers.title') }}
        </h1>
        <p class="text-muted-foreground text-sm">{{ $t('optimizations.transferSuggestions.description') }}</p>
      </div>
      <DocsLink
        path="/transfers-and-refunds/link-existing-transactions/#find-pairs-with-transfer-matching"
        class="text-sm font-semibold"
      />
    </header>

    <!-- Main container — always rendered, holds either content or empty/initial/loading states -->
    <Card class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <ScanControls
        v-model:period="period"
        v-model:include-out-of-wallet="includeOutOfWallet"
        v-model:ai-review="aiReview"
        :is-loading="isScanning"
        class="shrink-0"
        @scan="scanFromScratch"
      />

      <div
        v-if="hasScanned || rejectedTotal"
        class="text-muted-foreground @container/results flex shrink-0 items-center gap-3 border-b px-4 py-2 text-sm"
      >
        <!-- The All chip carries the same count, so a narrow bar drops this line. -->
        <span v-if="hasScanned" class="hidden shrink-0 @4xl/results:inline">
          <!-- Reserves the widest count's digits so switching score chips never moves the chips. -->
          <span
            class="text-foreground inline-block text-right font-semibold tabular-nums"
            :style="{ minWidth: `${String(Math.max(scoreCounts.all, shownTotal)).length}ch` }"
          >
            {{ shownTotal }}
          </span>
          {{ $t('optimizations.transferSuggestions.potentialTransfersFound') }}
        </span>
        <PillTabs
          v-if="hasScanned && scoreCounts.all > 0"
          :model-value="scoreFilter"
          :items="scoreFilterItems"
          size="sm"
          @update:model-value="handleScoreFilterChange"
        />
        <div class="ml-auto flex shrink-0 items-center gap-2">
          <Button
            v-if="rejectedTotal"
            variant="ghost"
            size="xs"
            :aria-label="$t('optimizations.transferSuggestions.rejected.title')"
            @click="rejectedDialogOpen = true"
          >
            <HistoryIcon class="size-4" />
            <span class="hidden @3xl/results:inline">{{
              $t('optimizations.transferSuggestions.rejected.action')
            }}</span>
            <span class="bg-muted text-foreground rounded-full px-1.5 text-xs tabular-nums">{{ rejectedTotal }}</span>
          </Button>
          <Button
            v-if="hasScanned && exactPairs.length > 0"
            variant="soft-primary"
            size="xs"
            :disabled="bulkLinkMutation.isPending.value"
            :aria-label="$t('optimizations.transferSuggestions.bulkLink.action', { count: exactPairs.length })"
            @click="bulkLinkConfirmOpen = true"
          >
            <LinkIcon class="size-4" />
            <span class="hidden @3xl/results:inline">
              {{ $t('optimizations.transferSuggestions.bulkLink.action', { count: exactPairs.length }) }}
            </span>
            <span class="tabular-nums @3xl/results:hidden">{{ exactPairs.length }}</span>
          </Button>
        </div>
      </div>

      <div class="flex min-h-0 flex-1 overflow-hidden">
        <template v-if="hasScanned && visibleItems.length > 0">
          <!-- Left panel: virtualized expense list -->
          <div
            :class="cn('relative w-full shrink-0', !isSinglePanel && 'border-r')"
            :style="isSinglePanel ? undefined : { width: `${listWidth}px` }"
          >
            <component :is="isSinglePanel ? 'div' : ScrollArea" ref="leftScrollAreaRef" class="size-full">
              <div ref="listRef" :style="{ height: `${totalSize}px`, width: '100%', position: 'relative' }">
                <div
                  v-for="virtualRow in virtualRows"
                  :key="String(virtualRow.key)"
                  :style="{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualRow.start - scrollMargin}px)`,
                  }"
                >
                  <template v-if="virtualRow.index < visibleItems.length">
                    <div class="px-2 py-0.5">
                      <ExpenseListItem
                        :item="visibleItems[virtualRow.index]!"
                        :is-selected="selectedItemIndex === virtualRow.index"
                        @select="handleSelectExpense(virtualRow.index)"
                      />
                    </div>
                  </template>
                  <template v-else>
                    <div class="text-muted-foreground flex items-center justify-center py-3 text-xs">
                      {{ $t('optimizations.transferSuggestions.scanning') }}
                    </div>
                  </template>
                </div>
              </div>
            </component>
            <ResizeHandle
              v-if="!isSinglePanel"
              edge="right"
              :label="$t('optimizations.transferSuggestions.resizeList')"
              @start="startListResize"
              @reset="resetListWidth"
            />
          </div>

          <!-- Right panel: suggestions (desktop) -->
          <div class="hidden min-w-0 flex-1 flex-col overflow-hidden lg:flex">
            <div v-if="showAiRescanHint" class="bg-primary/10 @container shrink-0 border-b px-4 py-2.5 text-sm">
              <div class="flex flex-col gap-2 @lg:flex-row @lg:items-center @lg:gap-3">
                <div class="flex min-w-0 flex-1 gap-2.5">
                  <SparklesIcon class="text-primary-text mt-0.5 size-4 shrink-0" />
                  <div class="min-w-0">
                    <p class="font-semibold">
                      {{ $t('optimizations.transferSuggestions.aiReview.rescanBanner.title') }}
                    </p>
                    <p class="text-muted-foreground">
                      {{ $t('optimizations.transferSuggestions.aiReview.rescanBanner.body') }}
                    </p>
                  </div>
                </div>
                <Button size="sm" class="ml-6.5 shrink-0 self-start @lg:ml-0 @lg:self-center" @click="rescanWithAi">
                  {{ $t('optimizations.transferSuggestions.aiReview.rescanHint') }}
                </Button>
              </div>
            </div>
            <SuggestionsPanel
              :selected-item="selectedItem"
              :is-linking="linkMutation.isPending.value"
              :is-skipping="skipMutation.isPending.value"
              @link="handleLink"
              @skip="handleSkip"
              @record-click="handleTransactionClick"
            />
          </div>
        </template>

        <!-- Empty state (after scan, no results) -->
        <div
          v-else-if="hasScanned && visibleItems.length === 0 && !isScanning"
          class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12"
        >
          <SearchXIcon class="text-muted-foreground size-12" />
          <div class="text-center">
            <p class="font-medium">{{ $t('optimizations.transferSuggestions.empty.title') }}</p>
            <p class="text-muted-foreground mt-1 text-sm">
              {{ $t('optimizations.transferSuggestions.empty.description') }}
            </p>
          </div>
        </div>

        <!-- Initial state (before first scan) -->
        <div
          v-else-if="!hasScanned && !isScanning"
          class="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-12"
        >
          <SparklesIcon class="text-muted-foreground size-12" />
          <div class="text-center">
            <p class="font-medium">{{ $t('optimizations.transferSuggestions.initial.title') }}</p>
            <p class="text-muted-foreground mt-1 max-w-md text-sm">
              {{ $t('optimizations.transferSuggestions.initial.description') }}
            </p>
          </div>
        </div>

        <!-- Loading state -->
        <div v-else-if="isScanning && allItems.length === 0" class="flex flex-1 items-center justify-center py-12">
          <div class="flex flex-col items-center gap-3">
            <div class="bg-primary/30 size-8 animate-ping rounded-full" />
            <p class="text-muted-foreground text-sm">
              {{
                aiReview
                  ? $t('optimizations.transferSuggestions.aiReview.reviewing')
                  : $t('optimizations.transferSuggestions.scanning')
              }}
            </p>
          </div>
        </div>
      </div>
    </Card>

    <!-- Single-panel: suggestions in a dialog/drawer -->
    <ResponsiveDialog
      v-if="isSinglePanel"
      v-model:open="suggestionsDialogOpen"
      no-internal-scroll
      dialog-content-class="max-w-2xl max-h-[85vh] px-0 pb-0 overflow-hidden"
      drawer-content-class="max-h-[85vh] !px-0 !pb-0"
    >
      <template #title>
        <div class="px-4">
          {{ $t('optimizations.transferSuggestions.suggestionsFor') }}
        </div>
      </template>
      <SuggestionsPanel
        :selected-item="selectedItem"
        :is-linking="linkMutation.isPending.value"
        :is-skipping="skipMutation.isPending.value"
        @link="handleLink"
        @skip="handleSkip"
        @record-click="handleTransactionClick"
      />
    </ResponsiveDialog>

    <RejectedSuggestionsDialog
      v-model:open="rejectedDialogOpen"
      @linked="handleRejectedLinked"
      @restored="rescanIfAllowed"
    />

    <ResponsiveAlertDialog
      v-model:open="bulkLinkConfirmOpen"
      :confirm-label="$t('optimizations.transferSuggestions.bulkLink.confirm')"
      :confirm-disabled="bulkLinkMutation.isPending.value"
      @confirm="bulkLinkMutation.mutate(exactPairs)"
    >
      <template #title>
        {{ $t('optimizations.transferSuggestions.bulkLink.title', { count: exactPairs.length }, exactPairs.length) }}
      </template>
      <template #description>{{ $t('optimizations.transferSuggestions.bulkLink.description') }}</template>
    </ResponsiveAlertDialog>

    <!-- Manage transaction dialog -->
    <UseDialogTemplate>
      <ManageTransactionDialogContent v-bind="dialogProps" @close-modal="closeDialog" />
    </UseDialogTemplate>

    <template v-if="isSinglePanel">
      <Drawer.Drawer v-model:open="isDialogVisible">
        <Drawer.DrawerContent custom-indicator>
          <Drawer.DrawerTitle class="sr-only">{{ $t('transactions.list.detailsTitle') }}</Drawer.DrawerTitle>
          <Drawer.DrawerDescription class="sr-only">{{
            $t('transactions.list.detailsDescription')
          }}</Drawer.DrawerDescription>
          <SlotContent />
        </Drawer.DrawerContent>
      </Drawer.Drawer>
    </template>
    <template v-else>
      <Dialog.Dialog v-model:open="isDialogVisible">
        <Dialog.DialogContent
          custom-close
          :class="cn('max-h-[90dvh] w-full overflow-hidden p-0', isCompactDialog ? 'max-w-lg' : 'max-w-225')"
        >
          <Dialog.DialogTitle class="sr-only">{{ $t('transactions.list.detailsTitle') }}</Dialog.DialogTitle>
          <Dialog.DialogDescription class="sr-only">{{
            $t('transactions.list.detailsDescription')
          }}</Dialog.DialogDescription>
          <SlotContent />
        </Dialog.DialogContent>
      </Dialog.Dialog>
    </template>

    <!-- Dedicated loan-payment dialog: handleRecordClick routes transfer_to_loan rows here. -->
    <LoanPaymentDialog
      v-if="loanDialogProps.loanAccount"
      :open="isLoanDialogVisible"
      :loan-account="loanDialogProps.loanAccount"
      :transaction="loanDialogProps.transaction"
      :opposite-transaction="loanDialogProps.oppositeTransaction"
      @update:open="(value) => !value && closeLoanDialog()"
    />
  </div>
</template>
