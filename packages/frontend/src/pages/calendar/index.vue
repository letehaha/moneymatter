<script setup lang="ts">
import { markSubscriptionPeriodPaid, skipSubscriptionPeriod } from '@/api/subscriptions';
import { loadTransactionsByTransferId } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { getPlanTitle } from '@/common/utils/planned-transactions';
import PageWrapper from '@/components/common/page-wrapper.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import ResizeHandle from '@/components/common/resize-handle.vue';
import PickTransactionDialog from '@/components/dialogs/pick-transaction-dialog.vue';
import { FORM_TYPES } from '@/components/dialogs/manage-transaction/types';
import AccountMultiSelectField from '@/components/fields/account-multi-select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { PillTabs } from '@/components/lib/ui/pill-tabs';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import TransactionDetailsModal from '@/components/transactions-list/transaction-details-modal.vue';
import { useManageTransactionDialog } from '@/components/transactions-list/use-manage-transaction-dialog';
import ErrorState from '@/components/widgets/components/error-state.vue';
import { useConfirmPlan } from '@/composable/data-queries/planned-transactions';
import { useInvalidateSubscriptionQueries } from '@/composable/data-queries/subscriptions';
import { notifyMutationError, useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import { openCreateTransactionDialog } from '@/composable/global-state/create-transaction-dialog';
import { useAccountDropdownPrefs } from '@/composable/use-account-dropdown-prefs';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { useFrameLayout } from '@/composable/use-frame-panel-layout';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import SubscriptionMarkPaidDialog from '@/pages/planned/subscriptions/components/subscription-mark-paid-dialog.vue';
import { isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useCurrenciesStore } from '@/stores';
import {
  type AccountModel,
  type LowBalanceForecastEntry,
  type RecordId,
  type TransactionModel,
  isCashCategory,
  isDedicatedFlowAccountCategory,
  isTwoLegTransfer,
} from '@bt/shared/types';
import {
  AlertCircleIcon,
  ChevronLeftIcon,
  CircleAlertIcon,
  ChevronRightIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  WalletIcon,
} from '@lucide/vue';
import { createReusableTemplate, useElementBounding, useLocalStorage, useNow, useWindowSize } from '@vueuse/core';
import {
  addMonths,
  addWeeks,
  endOfMonth,
  getHours,
  getMinutes,
  isSameMonth,
  parseISO,
  set,
  startOfMonth,
} from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, defineAsyncComponent, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import {
  type CalendarItem,
  type CalendarItemAction,
  buildCalendarItems,
  buildMonthGridDays,
  buildMonthSummary,
  buildOverdueSubscriptionItems,
  groupItemsByDay,
  isNegativeBalanceAlarming,
  toDayKey,
} from './calendar-items';
import { isPastForwardLimit } from './calendar-navigation';
import AttentionSection from './components/attention-section.vue';
import DayPanel from './components/day-panel.vue';
import ItemActionsDialog from './components/item-actions-dialog.vue';
import MonthGrid from './components/month-grid.vue';
import { useCalendarData } from './use-calendar-data';

const [DefinePanelContent, PanelContent] = createReusableTemplate();

const ManageTransactionDialogContent = defineAsyncComponent(
  () => import('@/components/dialogs/manage-transaction/dialog-content.vue'),
);

const { t } = useI18n();
const router = useRouter();
const { format, locale } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const frameRef = ref<HTMLElement | null>(null);
const { panelWidth, panelOpen, startResize, resetPanelWidth, isNarrow, isPanelAttached, isPanelFloating, isPanelTab } =
  useFrameLayout({ frameRef, storageKey: 'calendar' });
// The frame measures 0 while it is not rendered (error or empty state), which would read as narrow.
const isCompactHeader = computed(() => isNarrow.value && frameRef.value !== null);

const PANEL_BOTTOM_GAP = 16;
const attachedPanelRef = ref<HTMLElement | null>(null);
const { top: attachedPanelTop } = useElementBounding(attachedPanelRef);
const { height: windowHeight } = useWindowSize();
// Until the panel sticks, it starts below the page header, so its height follows its own top to keep its end on screen.
const attachedPanelMaxHeight = computed(() => {
  if (!attachedPanelRef.value) return undefined;
  const stickyTop = parseFloat(getComputedStyle(attachedPanelRef.value).top) || 0;
  return `${windowHeight.value - Math.max(attachedPanelTop.value, stickyTop) - PANEL_BOTTOM_GAP}px`;
});
const { baseCurrency } = storeToRefs(useCurrenciesStore());
const baseCurrencyCode = computed(() => baseCurrency.value?.currency?.code ?? null);
const accountsStore = useAccountsStore();
const {
  activeAccounts,
  accountsRecord,
  isAccountsFetched,
  isAccountsError,
  plannedTargetableAccountsActiveFirst,
  txTargetableSourceAccountsActiveFirst,
} = storeToRefs(accountsStore);
const { categoriesMap } = storeToRefs(useCategoriesStore());
const { resolveDefaultAccount } = useAccountDropdownPrefs();

// Plans are owner-only and the forecast rejects accounts the user does not own.
const isOfferedAccount = (account: AccountModel) =>
  (!account.share || account.share.isOwner === true) &&
  isCashCategory({ category: account.accountCategory }) &&
  !isDedicatedFlowAccountCategory(account.accountCategory);

const offeredAccounts = computed(() => activeAccounts.value.filter(isOfferedAccount));
const offeredIds = computed(() => new Set(offeredAccounts.value.map((account) => account.id)));

const storedAccountIds = useLocalStorage<RecordId[]>('calendar:account-ids', []);
const selectedAccountIds = computed({
  get: () =>
    (Array.isArray(storedAccountIds.value) ? storedAccountIds.value : []).filter((id) => offeredIds.value.has(id)),
  set: (ids: RecordId[]) => {
    storedAccountIds.value = ids;
  },
});
const scopeAccounts = computed(() =>
  selectedAccountIds.value.length
    ? offeredAccounts.value.filter((account) => selectedAccountIds.value.includes(account.id))
    : offeredAccounts.value,
);
const scopeAccountIds = computed(() => scopeAccounts.value.map((account) => account.id));
const isBalanceAlarming = computed(() => isNegativeBalanceAlarming({ accounts: scopeAccounts.value }));
const scopeLabel = computed(() => {
  const ids = selectedAccountIds.value;
  if (ids.length === 0) return t('calendar.scope.allAccounts');
  if (ids.length === 1) return accountsRecord.value[ids[0]!]?.name ?? '';
  return t('calendar.scope.accounts', { count: ids.length }, ids.length);
});

const itemsFilter = ref('all');
const filterTabs = computed(() => [
  { value: 'all', label: t('calendar.filter.all') },
  {
    value: 'planned',
    label: t(isCompactHeader.value ? 'calendar.filter.planned' : 'calendar.filter.plannedAndRecurring'),
  },
]);

const clock = useNow({ interval: 60_000 });
const todayKey = computed(() => toDayKey({ date: clock.value }));
const visibleMonth = ref(startOfMonth(new Date()));
const selectedDayKey = ref(todayKey.value);

const gridDays = computed(() =>
  buildMonthGridDays({ month: visibleMonth.value, weekStartsOn: locale.value.options?.weekStartsOn ?? 1 }),
);
const fromKey = computed(() => toDayKey({ date: gridDays.value[0]! }));
const toKey = computed(() => toDayKey({ date: gridDays.value.at(-1)! }));
const monthLabel = computed(() => format(visibleMonth.value, 'LLLL yyyy'));
const monthName = computed(() => format(visibleMonth.value, 'LLLL'));
const yearLabel = computed(() => format(visibleMonth.value, 'yyyy'));
const isWeekView = ref(false);
const isWeekGrid = computed(() => isNarrow.value && isWeekView.value);
const isCurrentMonth = computed(() => isSameMonth(visibleMonth.value, parseISO(todayKey.value)));

const goToMonth = ({ month }: { month: Date }) => {
  visibleMonth.value = startOfMonth(month);
  selectedDayKey.value = isSameMonth(month, parseISO(todayKey.value)) ? todayKey.value : toDayKey({ date: month });
};
const goToDay = ({ dayKey }: { dayKey: string }) => {
  visibleMonth.value = startOfMonth(parseISO(dayKey));
  selectDay({ dayKey });
};
const selectDay = ({ dayKey }: { dayKey: string }) => {
  selectedDayKey.value = dayKey;
  if (isPanelTab.value) panelOpen.value = true;
};
const isAtFutureLimit = computed(() =>
  isPastForwardLimit({
    todayKey: todayKey.value,
    visibleMonth: visibleMonth.value,
    selectedDayKey: selectedDayKey.value,
    isWeekGrid: isWeekGrid.value,
  }),
);
const stepPeriod = ({ step }: { step: 1 | -1 }) => {
  if (step === 1 && isAtFutureLimit.value) return;
  if (isWeekGrid.value) goToDay({ dayKey: toDayKey({ date: addWeeks(parseISO(selectedDayKey.value), step) }) });
  else goToMonth({ month: addMonths(visibleMonth.value, step) });
};

const {
  transactions,
  isTransactionsTruncated,
  overduePlans,
  occurrences,
  todayOccurrences,
  subscriptions,
  balanceByDay,
  balanceCurrencyCode,
  excludedAccountIds,
  lowBalanceEntries: forecastLowBalanceEntries,
  isItemsLoading,
  isBalanceLoading,
  isError,
  refetch,
  isSecondaryError,
  refetchSecondary,
} = useCalendarData({
  fromKey,
  toKey,
  todayKey,
  scopeAccountIds,
  selectedAccountIds,
  enabled: isAccountsFetched,
});

const lowBalanceEntries = computed(() =>
  forecastLowBalanceEntries.value.filter((entry) => accountsRecord.value[entry.accountId]),
);
const subscriptionsById = computed(() => Object.fromEntries(subscriptions.value.map((item) => [item.id, item])));
const getTransactionName = ({ transaction }: { transaction: TransactionModel }) =>
  getPlanTitle({ plan: transaction, categoriesMap: categoriesMap.value, fallback: t('common.ui.other') });
const includeAccountless = computed(() => selectedAccountIds.value.length === 0);

const allItems = computed(() =>
  buildCalendarItems({
    transactions: transactions.value,
    overduePlans: overduePlans.value,
    occurrences: occurrences.value,
    subscriptionsById: subscriptionsById.value,
    todayKey: todayKey.value,
    scopeAccountIds: scopeAccountIds.value,
    includeAccountless: includeAccountless.value,
    getTransactionName,
  }),
);
const itemsByDay = computed(() =>
  groupItemsByDay({
    items: itemsFilter.value === 'planned' ? allItems.value.filter((item) => item.kind !== 'posted') : allItems.value,
  }),
);
const selectedDayItems = computed(() => itemsByDay.value.get(selectedDayKey.value) ?? []);
const FEED_MAX_DAYS = 5;
const feedDayKeys = computed(() =>
  [selectedDayKey.value, ...[...itemsByDay.value.keys()].filter((key) => key > selectedDayKey.value).sort()].slice(
    0,
    FEED_MAX_DAYS,
  ),
);
const displayCurrencyCode = computed(() => balanceCurrencyCode.value ?? baseCurrencyCode.value);
const monthEndKey = computed(() => toDayKey({ date: endOfMonth(visibleMonth.value) }));

const summaryStats = computed(() => {
  const currencyCode = displayCurrencyCode.value;
  if (!currencyCode) return [];
  const summary = buildMonthSummary({
    items: allItems.value,
    month: visibleMonth.value,
    currencyCode,
    baseCurrencyCode: baseCurrencyCode.value,
  });
  const monthEndBalance = balanceByDay.value.get(monthEndKey.value) ?? null;
  const toneOf = ({ amount }: { amount: number }) =>
    amount > 0 ? 'text-app-income-color' : amount < 0 ? 'text-app-expense-color' : undefined;
  const formatMoney = ({ amount }: { amount: number }) => formatAmountByCurrencyCode({ amount, currencyCode });

  return [
    {
      key: 'income',
      label: t('calendar.summary.income'),
      value: formatMoney({ amount: summary.income }),
      tone: 'text-app-income-color',
      isLoading: isItemsLoading.value,
    },
    {
      key: 'expense',
      label: t('calendar.summary.expense'),
      value: formatMoney({ amount: summary.expense }),
      isLoading: isItemsLoading.value,
    },
    {
      key: 'net',
      label: t('calendar.summary.net'),
      value: formatMoney({ amount: summary.net }),
      tone: toneOf({ amount: summary.net }),
      isLoading: isItemsLoading.value,
    },
    {
      key: 'planned',
      label: t('calendar.summary.planned'),
      value: formatMoney({ amount: summary.planned }),
      tone: toneOf({ amount: summary.planned }),
      isLoading: isItemsLoading.value,
    },
    {
      key: 'month-end',
      label: t('calendar.summary.monthEnd'),
      value:
        monthEndBalance === null
          ? '—'
          : `${monthEndKey.value > todayKey.value ? '≈ ' : ''}${formatMoney({ amount: monthEndBalance })}`,
      tone:
        isBalanceAlarming.value && monthEndBalance !== null && monthEndBalance < 0
          ? 'text-destructive-text'
          : undefined,
      isLoading: isBalanceLoading.value,
    },
  ];
});
const selectedDayBalance = computed(() => balanceByDay.value.get(selectedDayKey.value) ?? null);

const overdueAttentionItems = computed(() => [
  ...allItems.value.filter((item) => item.kind === 'planned' && item.overdueSince),
  ...buildOverdueSubscriptionItems({
    subscriptions: subscriptions.value,
    todayOccurrences: todayOccurrences.value,
    todayKey: todayKey.value,
    scopeAccountIds: scopeAccountIds.value,
    includeAccountless: includeAccountless.value,
  }),
]);
const attentionCount = computed(() => overdueAttentionItems.value.length + lowBalanceEntries.value.length);
const isAttentionOpen = ref(true);
const selectedDayShortLabel = computed(() => format(parseISO(selectedDayKey.value), 'EEE, d MMM'));

const isAttentionSheetOpen = ref(false);
const selectOverdue = () => {
  isAttentionSheetOpen.value = false;
  goToDay({ dayKey: todayKey.value });
};
const selectLowBalance = ({ entry }: { entry: LowBalanceForecastEntry }) => {
  isAttentionSheetOpen.value = false;
  selectedAccountIds.value = [entry.accountId];
  goToDay({ dayKey: entry.date });
};

const { isDialogVisible, dialogProps, isCompactDialog, handleRecordClick, closeDialog } = useManageTransactionDialog();
const markPaidDialogRef = ref<InstanceType<typeof SubscriptionMarkPaidDialog> | null>(null);
const invalidateSubscriptionQueries = useInvalidateSubscriptionQueries();
const transactionChangeKey = [VUE_QUERY_GLOBAL_PREFIXES.transactionChange];

const confirmPlanMutation = useConfirmPlan();

const skipMutation = useInvalidatingMutation({
  mutationFn: skipSubscriptionPeriod,
  invalidateKeys: [transactionChangeKey],
  successKey: 'calendar.notifications.periodSkipped',
  errorKey: 'calendar.notifications.skipFailed',
  onSuccess: invalidateSubscriptionQueries,
});

const linkMutation = useInvalidatingMutation({
  mutationFn: markSubscriptionPeriodPaid,
  invalidateKeys: [transactionChangeKey],
  successKey: 'calendar.notifications.transactionLinked',
  errorKey: 'calendar.notifications.linkFailed',
  onSuccess: invalidateSubscriptionQueries,
});

const isActionPending = computed(
  () =>
    confirmPlanMutation.isPending.value ||
    skipMutation.isPending.value ||
    linkMutation.isPending.value ||
    (markPaidDialogRef.value?.isPending ?? false),
);
const pendingAction = ref<{ key: string; action: CalendarItemAction } | null>(null);

const openDetails = async ({ item }: { item: CalendarItem }) => {
  if (item.kind === 'recurring') {
    router.push({ name: ROUTES_NAMES.plannedSubscriptionDetails, params: { id: item.subscriptionId } });
    return;
  }
  const { transaction } = item;
  if (!isTwoLegTransfer(transaction.transferNature) || !transaction.transferId) {
    handleRecordClick([transaction, undefined]);
    return;
  }
  let legs: TransactionModel[];
  try {
    legs = await loadTransactionsByTransferId(transaction.transferId);
  } catch (error) {
    notifyMutationError({ error, fallbackKey: 'calendar.notifications.transferLoadFailed' });
    if (!isHandledByApiClient({ error })) {
      captureException({ error, context: { source: 'calendarOpenTransfer', transactionId: transaction.id } });
    }
    return;
  }
  handleRecordClick([transaction, legs.find((leg) => leg.id !== transaction.id)]);
};

const actionsItem = ref<CalendarItem | null>(null);
const isActionsDialogOpen = ref(false);

const selectItem = ({ item }: { item: CalendarItem }) => {
  if (isMobile.value && item.kind !== 'posted') {
    actionsItem.value = item;
    isActionsDialogOpen.value = true;
    return;
  }
  openDetails({ item });
};

const markPaid = ({ item }: { item: CalendarItem }) => {
  pendingAction.value = { key: item.key, action: 'mark-paid' };
  if (item.kind === 'planned') {
    confirmPlanMutation.mutate({ plan: item.transaction });
    return;
  }
  const subscription = item.kind === 'recurring' ? subscriptionsById.value[item.subscriptionId] : undefined;
  if (item.kind !== 'recurring' || !item.periodId || !subscription) return;
  markPaidDialogRef.value?.triggerPay({ subscription, periodId: item.periodId });
};

const skip = ({ item }: { item: CalendarItem }) => {
  if (item.kind !== 'recurring' || !item.periodId) return;
  pendingAction.value = { key: item.key, action: 'skip' };
  skipMutation.mutate({ id: item.subscriptionId, periodId: item.periodId });
};

const linkItem = ref<CalendarItem | null>(null);
const isPickTransactionOpen = ref(false);
const linkTransactionType = computed(() =>
  linkItem.value?.kind === 'recurring'
    ? subscriptionsById.value[linkItem.value.subscriptionId]?.transactionType
    : undefined,
);

const startLink = ({ item }: { item: CalendarItem }) => {
  linkItem.value = item;
  isPickTransactionOpen.value = true;
};

const onPickTransaction = (transaction: TransactionModel) => {
  const item = linkItem.value;
  if (item?.kind !== 'recurring' || !item.periodId) return;
  pendingAction.value = { key: item.key, action: 'link' };
  linkMutation.mutate({ id: item.subscriptionId, periodId: item.periodId, transactionId: transaction.id });
};

const addTransactionOnDay = () => {
  const now = new Date();
  const isPlanned = selectedDayKey.value > todayKey.value;
  const singleAccount =
    selectedAccountIds.value.length === 1 ? (accountsRecord.value[selectedAccountIds.value[0]!] ?? null) : null;

  openCreateTransactionDialog({
    prefill: {
      type: FORM_TYPES.expense,
      account:
        singleAccount ??
        resolveDefaultAccount({
          accounts: isPlanned
            ? plannedTargetableAccountsActiveFirst.value
            : txTargetableSourceAccountsActiveFirst.value,
          useLastUsed: true,
        }),
      amount: null,
      time: set(parseISO(selectedDayKey.value), { hours: getHours(now), minutes: getMinutes(now) }),
      isPlanned,
    },
  });
};
</script>

<template>
  <PageWrapper>
    <div class="@container/calendar grid gap-3">
      <DefinePanelContent>
        <div class="flex flex-col gap-4">
          <AttentionSection
            v-if="attentionCount > 0 && !isNarrow"
            v-model:open="isAttentionOpen"
            :overdue-items="overdueAttentionItems"
            :low-balance-entries="lowBalanceEntries"
            @select-overdue="selectOverdue"
            @select-low-balance="(entry) => selectLowBalance({ entry })"
          />
          <DayPanel
            :day-key="selectedDayKey"
            :today-key="todayKey"
            :items="selectedDayItems"
            :balance="selectedDayBalance"
            :currency-code="displayCurrencyCode"
            :base-currency-code="baseCurrencyCode"
            :is-balance-alarming="isBalanceAlarming"
            :is-balance-loading="isBalanceLoading"
            :is-items-loading="isItemsLoading"
            :scope-label="scopeLabel"
            :show-actions="!isMobile"
            :sticky-footer="!isNarrow"
            :pending-action="isActionPending ? pendingAction : null"
            @select-item="(item) => selectItem({ item })"
            @mark-paid="(item) => markPaid({ item })"
            @skip="(item) => skip({ item })"
            @link="(item) => startLink({ item })"
            @add="addTransactionOnDay"
          />
        </div>
      </DefinePanelContent>

      <header
        :class="cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2', isCompactHeader && 'flex-col items-stretch')"
      >
        <div v-if="isCompactHeader" class="flex min-w-0 items-center gap-0.5">
          <h1 class="min-w-0 flex-1 truncate text-xl font-bold tracking-tight first-letter:uppercase">
            {{ monthName }} <span class="text-muted-foreground font-semibold">{{ yearLabel }}</span>
          </h1>
          <DesktopOnlyTooltip
            v-if="attentionCount > 0"
            :content="$t('calendar.attention.trigger', { count: attentionCount }, attentionCount)"
          >
            <Button
              variant="ghost-destructive"
              size="icon"
              class="relative shrink-0"
              :aria-label="$t('calendar.attention.trigger', { count: attentionCount }, attentionCount)"
              @click="isAttentionSheetOpen = true"
            >
              <CircleAlertIcon class="size-5" />
              <span
                class="bg-destructive text-destructive-foreground absolute top-0.5 right-0 min-w-4 rounded-full px-1 text-xs leading-4 font-bold tabular-nums"
              >
                {{ attentionCount }}
              </span>
            </Button>
          </DesktopOnlyTooltip>
          <Button
            variant="soft-primary"
            size="sm"
            class="shrink-0 rounded-full font-semibold"
            :disabled="isCurrentMonth && selectedDayKey === todayKey"
            @click="goToDay({ dayKey: todayKey })"
          >
            {{ $t('calendar.nav.today') }}
          </Button>
          <DesktopOnlyTooltip :content="$t(isWeekGrid ? 'calendar.nav.previousWeek' : 'calendar.nav.previousMonth')">
            <Button
              variant="ghost-primary"
              size="icon-sm"
              class="shrink-0"
              :aria-label="$t(isWeekGrid ? 'calendar.nav.previousWeek' : 'calendar.nav.previousMonth')"
              @click="stepPeriod({ step: -1 })"
            >
              <ChevronLeftIcon class="size-5" />
            </Button>
          </DesktopOnlyTooltip>
          <DesktopOnlyTooltip :content="$t(isWeekGrid ? 'calendar.nav.nextWeek' : 'calendar.nav.nextMonth')">
            <Button
              variant="ghost-primary"
              size="icon-sm"
              class="shrink-0"
              :aria-label="$t(isWeekGrid ? 'calendar.nav.nextWeek' : 'calendar.nav.nextMonth')"
              :disabled="isAtFutureLimit"
              @click="stepPeriod({ step: 1 })"
            >
              <ChevronRightIcon class="size-5" />
            </Button>
          </DesktopOnlyTooltip>
        </div>
        <template v-else>
          <h1 class="text-2xl font-semibold tracking-tight">{{ $t('calendar.title') }}</h1>
          <span aria-hidden="true" class="text-muted-foreground/50 text-2xl font-light select-none">/</span>
          <div class="border-border bg-card flex h-10 min-w-0 items-center gap-1 rounded-lg border px-1">
            <DesktopOnlyTooltip :content="$t('calendar.nav.previousMonth')">
              <Button
                variant="ghost"
                size="icon-sm"
                class="shrink-0"
                :aria-label="$t('calendar.nav.previousMonth')"
                @click="stepPeriod({ step: -1 })"
              >
                <ChevronLeftIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
            <span class="min-w-32 px-1 text-center text-base font-semibold tabular-nums first-letter:uppercase">
              {{ monthLabel }}
            </span>
            <DesktopOnlyTooltip :content="$t('calendar.nav.nextMonth')">
              <Button
                variant="ghost"
                size="icon-sm"
                class="shrink-0"
                :aria-label="$t('calendar.nav.nextMonth')"
                :disabled="isAtFutureLimit"
                @click="stepPeriod({ step: 1 })"
              >
                <ChevronRightIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
          </div>
          <Button
            variant="outline"
            :disabled="isCurrentMonth && selectedDayKey === todayKey"
            @click="goToDay({ dayKey: todayKey })"
          >
            {{ $t('calendar.nav.today') }}
          </Button>
        </template>

        <div
          :class="
            cn('flex min-w-0 items-center gap-2', !isCompactHeader && 'max-@2xl/calendar:w-full @2xl/calendar:ml-auto')
          "
        >
          <PillTabs
            v-model="itemsFilter"
            :items="filterTabs"
            size="lg"
            :full-width="isCompactHeader"
            :class="isCompactHeader ? 'order-last min-w-0 flex-1' : 'shrink-0'"
          />
          <AccountMultiSelectField
            :model-value="selectedAccountIds"
            :class="
              isCompactHeader
                ? 'min-w-0 shrink-0 basis-2/5'
                : 'min-w-0 flex-1 @2xl/calendar:w-56 @2xl/calendar:flex-none'
            "
            :filter-accounts="isOfferedAccount"
            :placeholder="$t('calendar.scope.allAccounts')"
            @update:model-value="(ids) => (selectedAccountIds = ids as RecordId[])"
          />
        </div>
      </header>

      <ErrorState v-if="isAccountsError" :message="$t('calendar.loadError')" @retry="accountsStore.refetchAccounts()" />

      <ErrorState v-else-if="isError" :message="$t('calendar.loadError')" @retry="refetch" />

      <div
        v-else-if="isAccountsFetched && offeredAccounts.length === 0"
        class="flex flex-col items-center py-12 text-center"
      >
        <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
          <WalletIcon class="text-muted-foreground size-6" />
        </div>
        <h2 class="mb-2 text-lg font-semibold">{{ $t('calendar.empty.title') }}</h2>
        <p class="text-muted-foreground mb-4 max-w-md text-sm">{{ $t('calendar.empty.description') }}</p>
        <Button as-child>
          <RouterLink :to="{ name: ROUTES_NAMES.accounts }">{{ $t('calendar.empty.action') }}</RouterLink>
        </Button>
      </div>

      <section
        v-else
        ref="frameRef"
        :class="
          cn(
            'border-border bg-card grid min-w-0 overflow-clip rounded-lg border max-md:-mx-4 max-md:rounded-none max-md:border-x-0',
            isPanelAttached && 'grid-cols-[minmax(0,1fr)_var(--panel-width)]',
            isPanelTab && 'grid-cols-[minmax(0,1fr)_2.75rem]',
          )
        "
        :style="{ '--panel-width': `${panelWidth}px` }"
      >
        <div class="relative flex min-w-0 flex-col">
          <div class="border-border flex min-w-0 items-center gap-4 border-b px-4 py-2.5">
            <dl :class="cn('min-w-0 flex-1', isNarrow ? 'grid gap-1' : 'divide-border flex flex-wrap divide-x')">
              <div
                v-for="stat in summaryStats"
                :key="stat.key"
                :class="
                  cn('min-w-0', isNarrow ? 'flex items-baseline justify-between gap-3' : 'px-5 first:pl-0 last:pr-0')
                "
              >
                <dt class="text-muted-foreground truncate text-xs font-medium tracking-wide uppercase">
                  {{ stat.label }}
                </dt>
                <dd v-if="stat.isLoading" class="bg-muted my-1 h-5 w-24 animate-pulse rounded" />
                <dd
                  v-else
                  :class="cn('font-bold whitespace-nowrap tabular-nums', isNarrow ? 'text-sm' : 'text-lg', stat.tone)"
                >
                  {{ stat.value }}
                </dd>
              </div>
            </dl>

            <DesktopOnlyTooltip v-if="!isNarrow" :content="$t('calendar.panel.toggle')">
              <Button
                variant="outline"
                size="icon"
                :class="cn('shrink-0 self-start', panelOpen && 'text-primary-text')"
                :aria-label="$t('calendar.panel.toggle')"
                :aria-pressed="panelOpen"
                @click="panelOpen = !panelOpen"
              >
                <PanelRightIcon class="size-4" />
              </Button>
            </DesktopOnlyTooltip>
          </div>

          <div
            v-if="isTransactionsTruncated || (excludedAccountIds.length && !isBalanceLoading) || isSecondaryError"
            class="border-border text-muted-foreground flex flex-col gap-1 border-b px-4 py-2 text-sm"
          >
            <p v-if="isTransactionsTruncated">{{ $t('calendar.truncatedHint') }}</p>
            <p v-if="excludedAccountIds.length && !isBalanceLoading">
              {{ $t('calendar.excludedAccountsHint', { count: excludedAccountIds.length }, excludedAccountIds.length) }}
            </p>
            <div v-if="isSecondaryError" class="flex min-w-0 items-center justify-between gap-3">
              <span class="flex min-w-0 items-center gap-1.5">
                <AlertCircleIcon class="size-4 shrink-0" />
                {{ $t('calendar.secondaryLoadError') }}
              </span>
              <Button variant="outline" size="sm" class="shrink-0" @click="refetchSecondary">
                {{ $t('common.actions.retry') }}
              </Button>
            </div>
          </div>

          <div v-if="isPanelFloating" class="absolute top-2.5 right-2.5 z-20 h-0">
            <aside
              class="border-border bg-card absolute top-0 right-0 flex max-h-[calc(100dvh-var(--header-height)-6rem)] w-(--panel-width) overflow-hidden rounded-lg border shadow-2xl"
            >
              <div
                class="border-border bg-muted/40 hover:bg-primary/20 flex w-6 shrink-0 cursor-col-resize touch-none flex-col items-center justify-center border-r transition-colors"
                role="separator"
                aria-orientation="vertical"
                :aria-label="$t('calendar.panel.resize')"
                @pointerdown="startResize"
              >
                <DesktopOnlyTooltip :content="$t('calendar.panel.collapse')">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    class="h-6 w-5"
                    :aria-label="$t('calendar.panel.collapse')"
                    @pointerdown.stop
                    @click="panelOpen = false"
                  >
                    <ChevronRightIcon class="size-4" />
                  </Button>
                </DesktopOnlyTooltip>
              </div>
              <ScrollArea class="min-w-0 flex-1" viewport-class="max-h-[calc(100dvh-var(--header-height)-6rem)] p-4">
                <PanelContent />
              </ScrollArea>
            </aside>
          </div>

          <MonthGrid
            class="flex-1"
            :days="gridDays"
            :month="visibleMonth"
            :items-by-day="itemsByDay"
            :balance-by-day="balanceByDay"
            :currency-code="displayCurrencyCode"
            :base-currency-code="baseCurrencyCode"
            :is-balance-alarming="isBalanceAlarming"
            :is-balance-loading="isBalanceLoading"
            :is-items-loading="isItemsLoading"
            :selected-day-key="selectedDayKey"
            :today-key="todayKey"
            :compact="isNarrow"
            v-model:week-only="isWeekView"
            @step="(step) => stepPeriod({ step })"
            @select="(dayKey) => selectDay({ dayKey })"
          />

          <div v-if="isNarrow" class="border-border flex flex-col gap-4 border-t p-4">
            <DayPanel
              v-for="dayKey in feedDayKeys"
              :key="dayKey"
              variant="feed"
              :day-key="dayKey"
              :today-key="todayKey"
              :items="itemsByDay.get(dayKey) ?? []"
              :balance="balanceByDay.get(dayKey) ?? null"
              :currency-code="displayCurrencyCode"
              :base-currency-code="baseCurrencyCode"
              :is-balance-alarming="isBalanceAlarming"
              :is-balance-loading="isBalanceLoading"
              :is-items-loading="isItemsLoading"
              :scope-label="scopeLabel"
              :show-actions="!isMobile"
              :pending-action="isActionPending ? pendingAction : null"
              @select-item="(item) => selectItem({ item })"
              @mark-paid="(item) => markPaid({ item })"
              @skip="(item) => skip({ item })"
              @link="(item) => startLink({ item })"
            />
          </div>
        </div>

        <aside v-if="isPanelAttached" class="border-border relative border-l">
          <ResizeHandle
            edge="left"
            :label="$t('calendar.panel.resize')"
            @start="startResize"
            @reset="resetPanelWidth"
          />
          <div
            ref="attachedPanelRef"
            class="sticky top-(--header-height)"
            :style="{ '--panel-max-height': attachedPanelMaxHeight }"
          >
            <ScrollArea viewport-class="max-h-(--panel-max-height) p-4">
              <PanelContent />
            </ScrollArea>
          </div>
        </aside>

        <Button
          v-else-if="isPanelTab"
          variant="ghost"
          class="border-border bg-muted/40 h-auto items-start rounded-none border-l px-0 py-3"
          :aria-label="$t('calendar.panel.open')"
          @click="panelOpen = true"
        >
          <span class="sticky top-[calc(var(--header-height)+0.75rem)] flex flex-col items-center gap-3">
            <PanelRightOpenIcon class="text-muted-foreground size-4" />
            <span
              v-if="attentionCount > 0"
              class="bg-destructive text-destructive-foreground rounded-full px-1.5 text-xs font-semibold tabular-nums"
            >
              {{ attentionCount }}
            </span>
            <span class="rotate-180 text-xs font-semibold [writing-mode:vertical-rl] first-letter:uppercase">
              {{ selectedDayShortLabel }}
            </span>
          </span>
        </Button>
      </section>

      <ResponsiveDialog v-model:open="isAttentionSheetOpen">
        <template #title>{{ $t('calendar.attention.trigger', { count: attentionCount }, attentionCount) }}</template>
        <AttentionSection
          plain
          :overdue-items="overdueAttentionItems"
          :low-balance-entries="lowBalanceEntries"
          @select-overdue="selectOverdue"
          @select-low-balance="(entry) => selectLowBalance({ entry })"
        />
      </ResponsiveDialog>

      <ItemActionsDialog
        v-model:open="isActionsDialogOpen"
        :item="actionsItem"
        :is-action-pending="isActionPending"
        @mark-paid="(item) => nextTick(() => markPaid({ item }))"
        @skip="(item) => skip({ item })"
        @link="(item) => nextTick(() => startLink({ item }))"
        @open-details="(item) => nextTick(() => openDetails({ item }))"
      />

      <SubscriptionMarkPaidDialog ref="markPaidDialogRef" />

      <PickTransactionDialog
        v-model:open="isPickTransactionOpen"
        :transaction-type="linkTransactionType"
        @select="onPickTransaction"
      />

      <TransactionDetailsModal v-model:open="isDialogVisible" :mobile="isMobile" :is-compact="isCompactDialog">
        <ManageTransactionDialogContent v-bind="dialogProps" @close-modal="closeDialog" />
      </TransactionDetailsModal>
    </div>
  </PageWrapper>
</template>
