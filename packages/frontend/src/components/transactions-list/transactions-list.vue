<script lang="ts" setup>
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import type { TagsIndicatorVariant } from '@/components/common/tags-indicator.vue';
import { useScrollAreaContainer } from '@/composable/scroll-area-container';
import { type MatchingTransactions, useBulkTransactionActions } from '@/composable/use-bulk-transaction-actions';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import { TransactionModel, dedupeTransferLegs } from '@bt/shared/types';
import { type Range, type VirtualItem, defaultRangeExtractor, useVirtualizer } from '@tanstack/vue-virtual';
import { createReusableTemplate, useElementSize } from '@vueuse/core';
import { computed, defineAsyncComponent, ref, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';

import { SCROLL_AREA_IDS } from '../lib/ui/scroll-area/types';
import BulkActionDialogs from './bulk-action-dialogs.vue';
import BulkEditToolbar from './bulk-edit-toolbar.vue';
import DayHeader from './day-header.vue';
import {
  type DayHeaderRow,
  getFlowPadding,
  insertDayHeaders,
  isDayHeader,
  sumNetByDay,
  withDayHeaderOfFirstRow,
} from './day-headers';
import PlannedRowsToggle from './planned-rows-toggle.vue';
import TransactionDetailsModal from './transaction-details-modal.vue';
import TransactionGroupRecord, { type GroupRowData } from './transaction-group-record.vue';
import TransactionRecord from './transaction-record.vue';
import { useManageTransactionDialog } from './use-manage-transaction-dialog';
import { PLANNED_HEADER, useCollapsedPlanned } from './use-collapsed-planned';
import { getDisplayItemKey, isGroupRow, useTransactionsDisplay } from './use-transactions-display';

const { t } = useI18n();

const ManageTransactionDialogContent = defineAsyncComponent(
  () => import('@/components/dialogs/manage-transaction/dialog-content.vue'),
);
const TransactionGroupDialog = defineAsyncComponent(
  () => import('@/pages/transaction-groups/transaction-group-dialog.vue'),
);

const props = withDefaults(
  defineProps<{
    transactions: TransactionModel[];
    isTransactionRecord?: boolean;
    hasNextPage?: boolean;
    isFetchingNextPage?: boolean;
    paginate?: boolean;
    scrollAreaId?: SCROLL_AREA_IDS;
    rawList?: boolean; // whenever we don't need to show anything except actual records
    maxDisplay?: number; // maximum number of items to display after deduplication
    enableBulkEdit?: boolean;
    /** When true, content filters are active — groups dissolve and individual transactions show */
    contentFiltersActive?: boolean;
    /** For scoped lists (e.g. a single payee) where a group row would misrepresent the set and hide per-row actions */
    disableGrouping?: boolean;
    selectionScopeKey?: string;
    /** Totals and filters of the whole result set; enables "select all" beyond the loaded rows. */
    matching?: MatchingTransactions;
    compact?: boolean;
    hideDate?: boolean;
    hidePlannedMarker?: boolean;
    tagsVariant?: TagsIndicatorVariant;
    showAccount?: boolean;
    rowClass?: (params: { tx: TransactionModel }) => string | undefined;
    /** Group rows under sticky day headers with the day's net. Needs `paginate` and a newest-first date sort. */
    dayHeaders?: boolean;
  }>(),
  {
    isTransactionRecord: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    paginate: true,
    scrollAreaId: SCROLL_AREA_IDS.dashboard,
    enableBulkEdit: false,
    contentFiltersActive: false,
    disableGrouping: false,
  },
);
const emits = defineEmits(['fetch-next-page']);
const [DefineRowTemplate, UseRowTemplate] = createReusableTemplate<{
  item: TransactionModel | GroupRowData | typeof PLANNED_HEADER;
  index: number;
}>();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);

// Transaction display (deduplication, grouping, transfer normalization)
const { displayTransactions } = useTransactionsDisplay({
  transactions: () => props.transactions,
  contentFiltersActive: () => props.contentFiltersActive,
  disableGrouping: () => props.disableGrouping,
  maxDisplay: () => props.maxDisplay,
});

// Raw lists are narrow slices (e.g. the planned-overview widget), where collapsing would hide everything.
const { rows, visibleItems, isPlannedExpanded, plannedCount } = useCollapsedPlanned({
  items: displayTransactions,
  isPlanned: (item) => !isGroupRow(item) && item.isPlanned,
  enabled: () => !props.rawList,
});
const showDayHeaders = computed(() => props.dayHeaders && props.paginate);
const getRowDate = (row: (typeof rows.value)[number]) => {
  if (row === PLANNED_HEADER) return null;
  if (isGroupRow(row)) return row.dateTo;
  return getTransactionRowDate({ transaction: row });
};
const listRows = computed(() =>
  showDayHeaders.value ? insertDayHeaders({ rows: rows.value, getDate: getRowDate }) : rows.value,
);
// Totals cover the rows shown, with a collapsed group's members counted on the day the group row sits.
const dayTotals = computed(() => {
  if (!showDayHeaders.value) return new Map<string, number>();
  const groupDates = new Map(visibleItems.value.filter(isGroupRow).map((group) => [group.groupId, group.dateTo]));
  const groupIdOf = (tx: TransactionModel) => tx.transactionGroups?.[0]?.id;
  const shownTxs = visibleItems.value.filter((item): item is TransactionModel => !isGroupRow(item));
  const groupMembers = dedupeTransferLegs(props.transactions).filter((tx) => groupDates.has(groupIdOf(tx) ?? ''));
  return sumNetByDay({
    transactions: [...shownTxs, ...groupMembers],
    getDate: (tx) => groupDates.get(groupIdOf(tx) ?? '') ?? getTransactionRowDate({ transaction: tx }),
  });
});
const rowKey = (index: number) => {
  const row = listRows.value[index];
  if (row === PLANNED_HEADER) return 'planned-header';
  if (isDayHeader(row)) return `day-${row.key}`;
  return getDisplayItemKey(row, index);
};

// Transaction detail dialog (Dialog on desktop, Drawer on mobile).
const { isDialogVisible, dialogProps, isCompactDialog, handleRecordClick, closeDialog } = useManageTransactionDialog();

// Scroll / virtualizer setup
const scrollContainer = useScrollAreaContainer(props.scrollAreaId);

const listContainerRef = ref<HTMLElement | null>(null);
const scrollMargin = ref(0);

// The bulk toolbar is sticky at the top too, so the day header pins right below it. Its height
// can change after mount, which moves the list too.
const bulkToolbarRef = ref<InstanceType<typeof BulkEditToolbar> | null>(null);
const { height: bulkToolbarHeight } = useElementSize(
  computed(() => bulkToolbarRef.value?.$el as HTMLElement | undefined),
  undefined,
  { box: 'border-box' },
);

// Measure distance from scroll element top to list container top.
// TanStack Virtual needs this when the list is offset within the scroll element.
watch([listContainerRef, bulkToolbarHeight], ([el]) => {
  const scrollEl = scrollContainer?.value?.viewportElement;
  if (el && scrollEl) {
    scrollMargin.value = el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
  }
});

// Selection, eligibility, bulk mutations and dialog state — shared with the table view.
const bulkActions = useBulkTransactionActions({
  getTransactions: () => visibleItems.value.filter((item): item is TransactionModel => !isGroupRow(item)),
  getScopeKey: () => props.selectionScopeKey,
  getMatching: () => props.matching,
  getHasNextPage: () => props.hasNextPage,
});
const {
  selectedCount,
  isAllSelected,
  isGroupingBlocked,
  isTransactionSelectable,
  isTransactionSelected,
  toggleTransaction,
  clearSelection,
  getUnselectableReason,
  hasUndeletableSelected,
  selectedTotals,
  handleSelectAllToggle,
  isBulkEditDialogOpen,
  isCreateGroupDialogOpen,
  isAddToGroupDialogOpen,
  isBulkDeleteDialogOpen,
  isBulkLoading,
} = bulkActions;

// Group detail dialog
const isGroupDialogOpen = ref(false);
const groupDialogKey = ref(0);
const groupDialogId = ref<string | undefined>();

const handleGroupRowClick = (groupId: string) => {
  groupDialogId.value = groupId;
  groupDialogKey.value++;
  isGroupDialogOpen.value = true;
};

// Slot sizes include the 8px gap below; the header slot matches DayHeader's h-10 + mb-2.
const ROW_SIZE = 52 + 8;
const DAY_HEADER_SIZE = 40 + 8;

const virtualizer = useVirtualizer(
  computed(() => {
    const currentRows = listRows.value;
    return {
      count: currentRows.length + (props.hasNextPage ? 1 : 0),
      getScrollElement: () => scrollContainer?.value?.viewportElement,
      estimateSize: (index: number) => (isDayHeader(currentRows[index]) ? DAY_HEADER_SIZE : ROW_SIZE),
      // A fresh key fn per rows change makes the virtualizer re-measure when headers shift at the same count.
      getItemKey: (index: number) => rowKey(index),
      rangeExtractor: (range: Range) =>
        withDayHeaderOfFirstRow({ rows: currentRows, indexes: defaultRangeExtractor(range) }),
      overscan: 10,
      scrollMargin: scrollMargin.value,
      enabled: props.paginate && !!scrollContainer?.value?.viewportElement,
    };
  }),
);

defineExpose({
  virtualizer,
  scrollToIndex: (index: number) => virtualizer.value.scrollToIndex(index),
  scrollToOffset: (offset: number) => virtualizer.value.scrollToOffset(offset),
});

const virtualRows = computed(() => virtualizer.value.getVirtualItems());
const totalSize = computed(() => virtualizer.value.getTotalSize());

// Rows render in normal flow (spacers stand in for the rest), grouped by day, so each day's header
// sticks natively and its section's end pushes it off.
const renderedSections = computed(() => {
  type Entry = { item: VirtualItem; row: (typeof rows.value)[number] | undefined };
  const sections: { key: string | number; header: DayHeaderRow | null; entries: Entry[] }[] = [];
  for (const item of virtualRows.value) {
    const row = listRows.value[item.index];
    if (isDayHeader(row)) {
      sections.push({ key: rowKey(item.index), header: row, entries: [] });
    } else if (sections.length === 0) {
      sections.push({ key: 'leading', header: null, entries: [{ item, row }] });
    } else {
      sections.at(-1)!.entries.push({ item, row });
    }
  }
  return sections;
});
const flowPadding = computed(() =>
  getFlowPadding({ items: virtualRows.value, scrollMargin: scrollMargin.value, totalSize: totalSize.value }),
);

watchEffect(() => {
  const [lastItem] = [...virtualRows.value].reverse();

  if (!lastItem) return;

  if (lastItem.index >= listRows.value.length - 1 && props.hasNextPage && !props.isFetchingNextPage) {
    emits('fetch-next-page');
  }
});
</script>

<template>
  <div>
    <!-- Bulk edit toolbar -->
    <BulkEditToolbar
      v-if="enableBulkEdit && displayTransactions.length > 0"
      ref="bulkToolbarRef"
      :selected-count="selectedCount"
      :is-all-selected="isAllSelected"
      :is-loading="isBulkLoading"
      :has-undeletable-selected="hasUndeletableSelected"
      :selected-totals="selectedTotals"
      :matching-summary="matching?.summary"
      :is-grouping-blocked="isGroupingBlocked"
      @cancel="clearSelection"
      @edit="isBulkEditDialogOpen = true"
      @delete="isBulkDeleteDialogOpen = true"
      @create-group="isCreateGroupDialogOpen = true"
      @add-to-group="isAddToGroupDialogOpen = true"
      @select-all="handleSelectAllToggle"
    />

    <!-- Bulk edit / group / delete dialogs -->
    <BulkActionDialogs :actions="bulkActions" />

    <!-- Reusable row template: renders a group row or a transaction row with leading/trailing slots -->
    <DefineRowTemplate v-slot="{ item, index }">
      <PlannedRowsToggle
        v-if="item === PLANNED_HEADER"
        v-model="isPlannedExpanded"
        :count="plannedCount"
        class="h-13 w-full rounded-md"
      />
      <TransactionGroupRecord v-else-if="isGroupRow(item)" :group="item" @click="handleGroupRowClick" />

      <div v-else class="flex items-center gap-1">
        <slot name="row-leading" :tx="item as TransactionModel" />
        <div :class="['min-w-0 flex-1', rowClass?.({ tx: item as TransactionModel })]">
          <TransactionRecord
            :tx="item as TransactionModel"
            :show-checkbox="enableBulkEdit"
            :compact="compact"
            :hide-date="hideDate || showDayHeaders"
            :tags-variant="tagsVariant"
            :show-account="showAccount"
            :hide-planned-marker="hidePlannedMarker || !rawList"
            :is-selected="isTransactionSelected((item as TransactionModel).id)"
            :is-selectable="isTransactionSelectable(item as TransactionModel)"
            :unselectable-reason="getUnselectableReason(item as TransactionModel)"
            :index="index"
            @record-click="handleRecordClick"
            @selection-change="toggleTransaction"
          />
        </div>
        <slot
          name="row-trailing"
          :tx="item as TransactionModel"
          :open="() => handleRecordClick([item as TransactionModel, undefined])"
        />
      </div>
    </DefineRowTemplate>

    <template v-if="paginate">
      <div ref="listContainerRef" class="relative">
        <div v-bind="$attrs" v-if="transactions" class="w-full">
          <div :style="{ paddingTop: `${flowPadding.top}px`, paddingBottom: `${flowPadding.bottom}px` }">
            <section v-for="section in renderedSections" :key="section.key">
              <DayHeader
                v-if="section.header"
                :date="section.header.date"
                :total="dayTotals.get(section.header.dayKey)"
                class="mb-2"
                :style="{ top: `${bulkToolbarHeight}px` }"
              />
              <div
                v-for="entry in section.entries"
                :key="rowKey(entry.item.index)"
                :style="{ height: `${entry.item.size}px` }"
              >
                <UseRowTemplate v-if="entry.row" :item="entry.row" :index="entry.item.index" />
              </div>
            </section>
          </div>

          <div v-if="!rawList" class="flex h-10 items-center justify-center">
            <template v-if="!hasNextPage">{{ t('transactions.list.noMoreData') }}</template>
          </div>
        </div>

        <div
          v-if="!rawList"
          class="absolute right-0 bottom-0 left-0 flex h-10 items-center justify-center bg-white/5 empty:hidden"
        >
          <template v-if="isFetchingNextPage">{{ t('transactions.list.loadingMore') }}</template>
        </div>
      </div>
    </template>
    <template v-else>
      <div v-bind="$attrs" class="grid grid-cols-1 gap-2">
        <template v-for="(item, index) in rows" :key="rowKey(index)">
          <slot
            v-if="$slots['before-transaction'] && item !== PLANNED_HEADER && !isGroupRow(item)"
            name="before-transaction"
            :tx="item"
          />
          <UseRowTemplate :item="item" :index="index" />
        </template>
      </div>
    </template>

    <TransactionDetailsModal v-model:open="isDialogVisible" :mobile="isMobile" :is-compact="isCompactDialog">
      <ManageTransactionDialogContent v-bind="dialogProps" @close-modal="closeDialog" />
    </TransactionDetailsModal>

    <!-- Group detail dialog -->
    <TransactionGroupDialog v-model:open="isGroupDialogOpen" :key="groupDialogKey" :group-id="groupDialogId" />
  </div>
</template>
