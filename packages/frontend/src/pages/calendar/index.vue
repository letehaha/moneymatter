<script setup lang="ts">
import { markSubscriptionPeriodPaid, skipSubscriptionPeriod } from '@/api/subscriptions';
import { loadTransactionsByTransferId } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import { toDayKey } from '@/common/utils/date';
import { getPlanTitle } from '@/common/utils/planned-transactions';
import PageWrapper from '@/components/common/page-wrapper.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import ResizeHandle from '@/components/common/resize-handle.vue';
import PickTransactionDialog from '@/components/dialogs/pick-transaction-dialog.vue';
import { FORM_TYPES } from '@/components/dialogs/manage-transaction/types';
import AccountMultiSelectField from '@/components/fields/account-multi-select-field.vue';
import { Button } from '@/components/lib/ui/button';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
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
import { useScrollAreaContainer } from '@/composable/scroll-area-container';
import { SCROLL_AREA_IDS } from '@/components/lib/ui/scroll-area/types';
import { CUSTOM_BREAKPOINTS, useWindowBreakpoints } from '@/composable/window-breakpoints';
import SubscriptionMarkPaidDialog from '@/pages/planned/subscriptions/components/subscription-mark-paid-dialog.vue';
import { isHandledByApiClient, isNotFoundError } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useAccountsStore, useCategoriesStore, useCurrenciesStore } from '@/stores';
import {
  type AccountModel,
  type CalendarEvent,
  type CalendarLayer,
  type LowBalanceForecastEntry,
  type RecordId,
  SUBSCRIPTION_TYPES,
  type RecurringOccurrence,
  TRANSACTION_TYPES,
  type TransactionModel,
  isCashCategory,
  isTwoLegTransfer,
} from '@bt/shared/types';
import {
  ChevronLeftIcon,
  CircleAlertIcon,
  ChevronRightIcon,
  PanelRightIcon,
  PanelRightOpenIcon,
  WalletIcon,
} from '@lucide/vue';
import {
  createReusableTemplate,
  until,
  useElementBounding,
  useElementSize,
  useEventListener,
  useLocalStorage,
  useNow,
  useThrottleFn,
  useWindowSize,
} from '@vueuse/core';
import {
  addMonths,
  addWeeks,
  endOfMonth,
  endOfWeek,
  getHours,
  getMinutes,
  isSameMonth,
  isSameYear,
  parseISO,
  set,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed, defineAsyncComponent, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';

import {
  type CalendarConfirmation,
  type CalendarItem,
  type CalendarItemAction,
  buildCalendarItems,
  buildMonthGridDays,
  buildPeriodSummary,
  buildOverdueSubscriptionItems,
  groupItemsByDay,
  isNegativeBalanceAlarming,
  itemDueDay,
} from './calendar-items';
import { EVENT_LAYER, eventsOnDay, feedEventsForDay } from './calendar-events';
import { isPastForwardLimit } from './calendar-navigation';
import ActionConfirmDialog from './components/action-confirm-dialog.vue';
import AttentionSection from './components/attention-section.vue';
import CalendarSettings from './components/calendar-settings.vue';
import DayPanel from './components/day-panel.vue';
import ItemActionsDialog from './components/item-actions-dialog.vue';
import MonthGrid from './components/month-grid.vue';
import { buildFeedDayKeys } from './calendar-feed';
import { useCalendarData } from './use-calendar-data';
import { useCalendarFeed } from './use-calendar-feed';
import { useCalendarLayers } from './use-calendar-layers';

const [DefinePanelContent, PanelContent] = createReusableTemplate();
const [DefineFeedSkeleton, FeedSkeleton] = createReusableTemplate();
const [DefineLoadError, LoadError] = createReusableTemplate<{ message: string; retry: () => void }>();

const ManageTransactionDialogContent = defineAsyncComponent(
  () => import('@/components/dialogs/manage-transaction/dialog-content.vue'),
);

const { t } = useI18n();
const router = useRouter();
const { format, formatDay, locale } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const isMobile = useWindowBreakpoints(CUSTOM_BREAKPOINTS.uiMobile);
const frameRef = ref<HTMLElement | null>(null);
const {
  panelWidth,
  panelOpen,
  startResize,
  resetPanelWidth,
  isNarrow: isFrameNarrow,
  isPanelAttached,
  isPanelFloating,
  isPanelTab,
} = useFrameLayout({ frameRef, storageKey: 'calendar' });
// The frame measures 0 while it is not rendered (error or empty state), which would read as narrow.
const isNarrow = computed(() => isFrameNarrow.value && frameRef.value !== null);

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
  accounts,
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
  (!account.share || account.share.isOwner === true) && isCashCategory({ category: account.accountCategory });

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
// Sorted: the accounts API has no order, and a reorder would restart the feed.
const scopeAccountIds = computed(() => scopeAccounts.value.map((account) => account.id).sort());
/** Must match the currency the forecast balances come in: the account's own for one account, the base one for several. */
const displayCurrencyCode = computed(() =>
  scopeAccounts.value.length === 1 ? scopeAccounts.value[0]!.currencyCode : baseCurrencyCode.value,
);
const { layers, isError: isLayersError, refetch: refetchLayers } = useCalendarLayers();
const isBalanceAlarming = computed(
  () => layers.value.lowBalanceWarnings && isNegativeBalanceAlarming({ accounts: scopeAccounts.value }),
);
const scopeLabel = computed(() => {
  const ids = selectedAccountIds.value;
  if (ids.length === 0) return t('calendar.scope.allAccounts');
  if (ids.length === 1) return accountsRecord.value[ids[0]!]?.name ?? '';
  return t('calendar.scope.accounts', { count: ids.length }, ids.length);
});

const clock = useNow({ interval: 60_000 });
const todayKey = computed(() => toDayKey({ date: clock.value }));
const visibleMonth = ref(startOfMonth(new Date()));
const selectedDayKey = ref(todayKey.value);
/** The day the narrow layout's feed opens on; only explicit navigation moves it, never the feed's own scroll. */
const feedAnchorKey = ref(todayKey.value);

const weekStartsOn = computed(() => locale.value.options?.weekStartsOn ?? 1);
const gridDays = computed(() => buildMonthGridDays({ month: visibleMonth.value, weekStartsOn: weekStartsOn.value }));
const fromKey = computed(() => toDayKey({ date: gridDays.value[0]! }));
const toKey = computed(() => toDayKey({ date: gridDays.value.at(-1)! }));
const monthLabel = computed(() => format(visibleMonth.value, 'LLLL yyyy'));
const monthName = computed(() => format(visibleMonth.value, 'LLLL'));
const yearLabel = computed(() => format(visibleMonth.value, 'yyyy'));
// Narrow frames pin a week strip over an endless feed; the month opens as a panel over the feed.
const isMonthOpen = ref(false);
// An open popover or dialog takes Escape first.
useEventListener('keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && !document.querySelector('[data-dismissable-layer][data-state="open"]')) {
    isMonthOpen.value = false;
  }
});
const isWeekPeriod = computed(() => isNarrow.value && !isMonthOpen.value);
const isCurrentYear = computed(() => isSameYear(visibleMonth.value, parseISO(todayKey.value)));
const isCurrentMonth = computed(() => isSameMonth(visibleMonth.value, parseISO(todayKey.value)));

const scrollContainer = useScrollAreaContainer(SCROLL_AREA_IDS.dashboard);
const scrollElement = computed<HTMLElement | null>(() => scrollContainer.value?.viewportElement ?? null);
const stickyRef = ref<HTMLElement | null>(null);
const feedRef = ref<HTMLElement | null>(null);
const { height: stickyHeight } = useElementSize(stickyRef, undefined, { box: 'border-box' });
const pageHeaderRef = ref<HTMLElement | null>(null);
const { height: pageHeaderHeight } = useElementSize(pageHeaderRef, undefined, { box: 'border-box' });
// Narrow frames pin the page header above the strip: the feed above it never ends, so the page top is out of reach.
const pinnedHeaderHeight = computed(() => (isNarrow.value ? pageHeaderHeight.value : 0));
const stickyBottom = () =>
  stickyRef.value?.getBoundingClientRect().bottom ?? scrollElement.value?.getBoundingClientRect().top ?? 0;

const feedDayElement = ({ dayKey }: { dayKey: string }) =>
  feedRef.value?.querySelector<HTMLElement>(`[data-day-key="${dayKey}"]`) ?? null;
/** Where the strip's bottom sits once it sticks, so the anchor lands right under it even before it does. */
const stuckStickyBottom = () => {
  if (!stickyRef.value || !scrollElement.value) return stickyBottom();
  return (
    scrollElement.value.getBoundingClientRect().top +
    parseFloat(getComputedStyle(stickyRef.value).top) +
    stickyRef.value.offsetHeight
  );
};
// Explicit navigation puts the anchor day under the strip on the first render that has it.
let isAnchorScrollPending = false;
const settleAnchorScroll = () => {
  if (!isAnchorScrollPending || !feedRef.value) return;
  const anchor = feedDayElement({ dayKey: feedAnchorKey.value });
  if (!anchor) return;
  isAnchorScrollPending = false;
  const gap = parseFloat(getComputedStyle(feedRef.value).paddingTop);
  scrollElement.value?.scrollBy({ top: anchor.getBoundingClientRect().top - gap - stuckStickyBottom() });
};

// A load that adds no days stops the auto-loading, so a quiet stretch can't load every month up to the limit.
const feedDaysAtLastLoad = ref(-1);
const feedEarlierDaysAtLastLoad = ref(-1);
const resetFeedStall = () => {
  feedDaysAtLastLoad.value = -1;
  feedEarlierDaysAtLastLoad.value = -1;
};
watch(layers, resetFeedStall);

const restartFeed = () => {
  resetFeedStall();
  feedAnchorKey.value = selectedDayKey.value;
  isAnchorScrollPending = isNarrow.value;
  nextTick(settleAnchorScroll);
};

// Also fires once the frame first measures narrow, so the week feed opens on the anchor.
watch(isNarrow, restartFeed);
// Another account set reloads the feed from scratch, so the kept scroll position would land months earlier.
watch(() => scopeAccountIds.value.join(), restartFeed);

const goToMonth = ({ month }: { month: Date }) => {
  visibleMonth.value = startOfMonth(month);
  selectedDayKey.value = isSameMonth(month, parseISO(todayKey.value)) ? todayKey.value : toDayKey({ date: month });
  restartFeed();
};
const goToDay = ({ dayKey }: { dayKey: string }) => {
  visibleMonth.value = startOfMonth(parseISO(dayKey));
  selectedDayKey.value = dayKey;
  isMonthOpen.value = false;
  restartFeed();
  if (isPanelTab.value) panelOpen.value = true;
};
const isAtFutureLimit = computed(() =>
  isPastForwardLimit({
    todayKey: todayKey.value,
    visibleMonth: visibleMonth.value,
    selectedDayKey: selectedDayKey.value,
    isWeekGrid: isWeekPeriod.value,
  }),
);
const stepPeriod = ({ step }: { step: 1 | -1 }) => {
  if (step === 1 && isAtFutureLimit.value) return;
  if (isWeekPeriod.value) goToDay({ dayKey: toDayKey({ date: addWeeks(parseISO(selectedDayKey.value), step) }) });
  else goToMonth({ month: addMonths(visibleMonth.value, step) });
};

const {
  transactions,
  isTransactionsTruncated,
  overduePlans,
  occurrences,
  todayOccurrences,
  subscriptions,
  balanceByDay: forecastBalanceByDay,
  excludedAccountIds,
  lowBalanceEntries: forecastLowBalanceEntries,
  events,
  isItemsLoading,
  isBalanceLoading: isForecastLoading,
  isEventsLoading,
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
  layers.value.lowBalanceWarnings
    ? forecastLowBalanceEntries.value.filter((entry) => accountsRecord.value[entry.accountId])
    : [],
);
const balanceByDay = computed(() =>
  layers.value.expectedBalance ? forecastBalanceByDay.value : new Map<string, number>(),
);
const isBalanceLoading = computed(() => layers.value.expectedBalance && isForecastLoading.value);
const isExcludedAccountsHintShown = computed(() => layers.value.expectedBalance && excludedAccountIds.value.length > 0);
const isEventShown = ({ event }: { event: CalendarEvent }) => layers.value[EVENT_LAYER[event.kind]];
const visibleEvents = computed(() => events.value.filter((event) => isEventShown({ event })));
const subscriptionsById = computed(() => Object.fromEntries(subscriptions.value.map((item) => [item.id, item])));
const getTransactionName = ({ transaction }: { transaction: TransactionModel }) => {
  const targetName = transaction.transferTarget?.name;
  if (targetName) {
    return transaction.transactionType === TRANSACTION_TYPES.income
      ? t('calendar.item.transferTargetIncome', { name: targetName })
      : t('calendar.item.transferTargetPayment', { name: targetName });
  }
  // A posted row's note is usually the bank's raw text, so it gets the category title the transactions list shows.
  const categoryName = transaction.isPlanned ? null : categoriesMap.value[transaction.categoryId]?.name;
  return (
    categoryName ??
    getPlanTitle({ plan: transaction, categoriesMap: categoriesMap.value, fallback: t('common.ui.other') })
  );
};
const includeAccountless = computed(() => selectedAccountIds.value.length === 0);

const buildItems = ({
  transactions: itemTransactions,
  occurrences: itemOccurrences,
}: {
  transactions: TransactionModel[];
  occurrences: RecurringOccurrence[];
}) =>
  buildCalendarItems({
    transactions: itemTransactions,
    overduePlans: overduePlans.value,
    occurrences: itemOccurrences,
    subscriptionsById: subscriptionsById.value,
    todayKey: todayKey.value,
    scopeAccountIds: scopeAccountIds.value,
    includeAccountless: includeAccountless.value,
    getTransactionName,
  });
const allItems = computed(() => buildItems({ transactions: transactions.value, occurrences: occurrences.value }));
const ITEM_LAYER: Record<CalendarItem['kind'], CalendarLayer> = {
  posted: 'pastTransactions',
  planned: 'plannedPayments',
  recurring: 'recurringPayments',
  loan: 'recurringPayments',
};
const isItemShown = ({ item }: { item: CalendarItem }) => layers.value[ITEM_LAYER[item.kind]];
const itemsByDay = computed(() => groupItemsByDay({ items: allItems.value.filter((item) => isItemShown({ item })) }));
const selectedDayEvents = computed(() => eventsOnDay({ events: visibleEvents.value, dayKey: selectedDayKey.value }));
const selectedDayItems = computed(() => itemsByDay.value.get(selectedDayKey.value) ?? []);

const feed = useCalendarFeed({
  anchorKey: feedAnchorKey,
  todayKey,
  scopeAccountIds,
  weekStartsOn,
  enabled: computed(() => isAccountsFetched.value && isNarrow.value),
});
const {
  loadedToKey: feedLoadedToKey,
  hasMore: hasMoreFeed,
  isLoadingMore: isFeedLoadingMore,
  isError: isFeedError,
  isLoadingEarlier: isFeedLoadingEarlier,
  isEarlierError: isFeedEarlierError,
  isTruncated: isFeedTruncated,
  isSecondaryError: isFeedSecondaryError,
  retry: retryFeed,
} = feed;
const isTruncatedHintShown = computed(() => isTransactionsTruncated.value || isFeedTruncated.value);
const isLoadHintShown = computed(() => isSecondaryError.value || isFeedSecondaryError.value || isLayersError.value);
const retryFailedLoads = () => {
  refetchSecondary();
  retryFeed();
  if (isLayersError.value) refetchLayers();
};
const feedEvents = computed(() => feed.events.value.filter((event) => isEventShown({ event })));
const feedItemsByDay = computed(() =>
  groupItemsByDay({
    items: buildItems({ transactions: feed.transactions.value, occurrences: feed.occurrences.value }).filter((item) =>
      isItemShown({ item }),
    ),
  }),
);
const feedDayKeys = computed(() =>
  buildFeedDayKeys({
    anchorKey: feedAnchorKey.value,
    loadedFromKey: feed.loadedFromKey.value,
    loadedToKey: feedLoadedToKey.value,
    busyDayKeys: [...feedItemsByDay.value.keys(), ...feedEvents.value.map((event) => event.startDate)],
  }),
);
// Built once per data change, so re-rendering the page hands every DayPanel the same arrays and none of them re-renders.
const NO_FEED_ITEMS: CalendarItem[] = [];
const NO_FEED_EVENTS: CalendarEvent[] = [];
const feedEventsByDay = computed(() => {
  const byDay = new Map<string, CalendarEvent[]>();
  feedDayKeys.value.forEach((dayKey) => {
    const dayEvents = feedEventsForDay({
      events: feedEvents.value,
      dayKey,
      isOpeningDay: dayKey === feedAnchorKey.value,
    });
    if (dayEvents.length) byDay.set(dayKey, dayEvents);
  });
  return byDay;
});
// While a new start loads, the feed keeps its height, so nothing below it jumps up and back.
const feedMinHeight = ref(0);
watch(feedLoadedToKey, (loadedToKey) => {
  feedMinHeight.value = loadedToKey ? 0 : (feedRef.value?.offsetHeight ?? 0);
});

const feedEndRef = ref<HTMLElement | null>(null);
const FEED_PRELOAD_MARGIN_PX = 600;
const FEED_EARLIER_PRELOAD_MARGIN_PX = 1500;
const FEED_SKELETON_ROWS = 3;
const FEED_EARLIER_SKELETON_BLOCKS = 3;
const feedEarlierDayCount = computed(() => feedDayKeys.value.indexOf(feedAnchorKey.value));
const feedLaterDayCount = computed(() => feedDayKeys.value.length - feedEarlierDayCount.value);
const isFeedAutoLoadStalled = computed(() => feedLaterDayCount.value === feedDaysAtLastLoad.value);
const loadMoreFeed = () => {
  const count = feedLaterDayCount.value;
  if (feed.loadMore()) feedDaysAtLastLoad.value = count;
};
// Measured, not observed: an observer's cached "visible" outlives the sentinel while a month loads.
const loadMoreFeedIfNearEnd = () => {
  const viewportBottom = scrollElement.value?.getBoundingClientRect().bottom;
  const endTop = feedEndRef.value?.getBoundingClientRect().top;
  if (viewportBottom === undefined || endTop === undefined || isFeedAutoLoadStalled.value) return;
  if (endTop - viewportBottom < FEED_PRELOAD_MARGIN_PX) loadMoreFeed();
};
watch([feedEndRef, feedLaterDayCount, isFeedAutoLoadStalled], loadMoreFeedIfNearEnd, { flush: 'post' });

const feedStartRef = ref<HTMLElement | null>(null);
const isFeedEarlierStalled = computed(() => feedEarlierDayCount.value === feedEarlierDaysAtLastLoad.value);
const loadEarlierFeed = () => {
  const count = feedEarlierDayCount.value;
  if (feed.loadEarlier()) feedEarlierDaysAtLastLoad.value = count;
};
const loadEarlierFeedIfNearStart = () => {
  const startBottom = feedStartRef.value?.getBoundingClientRect().bottom;
  if (startBottom === undefined || isFeedEarlierStalled.value) return;
  if (stickyBottom() - startBottom < FEED_EARLIER_PRELOAD_MARGIN_PX) loadEarlierFeed();
};

/** The first day at least partly below the strip; the 1px slack keeps a day that ends exactly at the strip out. */
const topVisibleFeedDay = () => {
  const stripBottom = stickyBottom();
  for (const element of feedRef.value?.querySelectorAll<HTMLElement>('[data-day-key]') ?? []) {
    const { top, bottom } = element.getBoundingClientRect();
    if (bottom > stripBottom + 1) return { dayKey: element.dataset.dayKey!, offset: top - stripBottom };
  }
  return null;
};
// Days added or resized above, or the start block changing height, push the visible days down, so scroll by the same amount.
// Offsets are taken from the strip, whose hints can change its height in the same update.
// This also stops the start marker from staying near the top and loading month after month on its own.
const feedStartState = computed(() => {
  if (isFeedEarlierError.value) return 'error';
  if (isFeedEarlierStalled.value && !isFeedLoadingEarlier.value) return 'stalled';
  return 'loading';
});
watch([feedDayKeys, feedItemsByDay, feedEventsByDay, feedStartState], async () => {
  const before = isAnchorScrollPending ? null : topVisibleFeedDay();
  await nextTick();
  if (isAnchorScrollPending) {
    settleAnchorScroll();
  } else if (before) {
    const element = feedDayElement({ dayKey: before.dayKey });
    if (element) {
      scrollElement.value?.scrollBy({ top: element.getBoundingClientRect().top - stickyBottom() - before.offset });
    }
  }
  loadEarlierFeedIfNearStart();
});

const FEED_SCROLL_THROTTLE_MS = 100;
/** In week view the strip and summary follow the feed's topmost day, without moving the feed itself. */
const followFeedScroll = useThrottleFn(
  () => {
    if (isMonthOpen.value) return;
    const topDayKey = topVisibleFeedDay()?.dayKey;
    if (!topDayKey || topDayKey === selectedDayKey.value) return;
    selectedDayKey.value = topDayKey;
    visibleMonth.value = startOfMonth(parseISO(topDayKey));
  },
  FEED_SCROLL_THROTTLE_MS,
  true,
);
useEventListener(scrollElement, 'scroll', followFeedScroll, { passive: true });
const loadFeedIfNearEdges = () => {
  loadMoreFeedIfNearEnd();
  loadEarlierFeedIfNearStart();
};
useEventListener(scrollElement, 'scroll', useThrottleFn(loadFeedIfNearEdges, FEED_SCROLL_THROTTLE_MS, true), {
  passive: true,
});

const monthEndKey = computed(() => toDayKey({ date: endOfMonth(visibleMonth.value) }));

const toneOf = ({ amount }: { amount: number }) =>
  amount > 0 ? 'text-app-income-color' : amount < 0 ? 'text-app-expense-color' : undefined;
const summarize = ({
  periodFromKey,
  periodToKey,
  currencyCode,
}: {
  periodFromKey: string;
  periodToKey: string;
  currencyCode: string;
}) => {
  const summary = buildPeriodSummary({
    items: allItems.value,
    fromKey: periodFromKey,
    toKey: periodToKey,
    todayKey: todayKey.value,
    currencyCode,
    baseCurrencyCode: baseCurrencyCode.value,
  });
  const formatMoney = ({ amount }: { amount: number }) => formatAmountByCurrencyCode({ amount, currencyCode });
  return {
    summary,
    formatMoney,
    income: {
      key: 'income',
      label: t('calendar.summary.income'),
      value: formatMoney({ amount: summary.income }),
      tone: 'text-app-income-color',
    },
    expense: {
      key: 'expense',
      label: t('calendar.summary.expense'),
      value: formatMoney({ amount: summary.expense }),
      tone: undefined,
    },
    planned: { value: formatMoney({ amount: summary.planned }), tone: toneOf({ amount: summary.planned }) },
  };
};

const summaryStats = computed(() => {
  const currencyCode = displayCurrencyCode.value;
  if (!currencyCode) return [];
  const { summary, formatMoney, income, expense, planned } = summarize({
    periodFromKey: toDayKey({ date: visibleMonth.value }),
    periodToKey: monthEndKey.value,
    currencyCode,
  });
  const monthEndBalance = balanceByDay.value.get(monthEndKey.value) ?? null;
  const isLoading = isItemsLoading.value;

  return [
    { ...income, isLoading },
    { ...expense, isLoading },
    {
      key: 'net',
      label: t('calendar.summary.net'),
      value: formatMoney({ amount: summary.net }),
      tone: toneOf({ amount: summary.net }),
      isLoading,
    },
    { ...planned, key: 'planned', label: t('calendar.summary.planned'), isLoading },
    layers.value.expectedBalance && {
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
  ].filter((stat) => stat !== false);
});
/** The narrow layout's three totals, for the week in week view and the month otherwise. */
const compactSummaryStats = computed(() => {
  const currencyCode = displayCurrencyCode.value;
  if (!currencyCode) return [];
  const selectedDay = parseISO(selectedDayKey.value);
  const { income, expense, planned } = summarize({
    periodFromKey: toDayKey({
      date: isWeekPeriod.value ? startOfWeek(selectedDay, { weekStartsOn: weekStartsOn.value }) : visibleMonth.value,
    }),
    periodToKey: isWeekPeriod.value
      ? toDayKey({ date: endOfWeek(selectedDay, { weekStartsOn: weekStartsOn.value }) })
      : monthEndKey.value,
    currencyCode,
  });
  return [income, expense, { ...planned, key: 'to-come', label: t('calendar.summary.toCome') }];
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
const selectOverdue = async ({ item }: { item: CalendarItem }) => {
  isAttentionSheetOpen.value = false;
  goToDay({ dayKey: todayKey.value });
  latestOpenId += 1;
  const openId = latestOpenId;
  await nextTick();
  await until(isItemsLoading).toBe(false);
  if (openId !== latestOpenId || selectedDayKey.value !== todayKey.value) return;
  const isListedToday = selectedDayItems.value.some(({ key }) => key === item.key);
  if (!isListedToday) openActions({ item });
};
const selectLowBalance = ({ entry }: { entry: LowBalanceForecastEntry }) => {
  isAttentionSheetOpen.value = false;
  selectedAccountIds.value = [entry.accountId];
  goToDay({ dayKey: entry.date });
};

const { isDialogVisible, dialogProps, handleRecordClick, closeDialog } = useManageTransactionDialog();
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

// Bumped on every click, so a slow transfer load never replaces a dialog opened by a later one.
let latestOpenId = 0;

const openDetails = async ({ item }: { item: CalendarItem }) => {
  latestOpenId += 1;
  const openId = latestOpenId;
  if (item.kind === 'recurring') {
    router.push({ name: ROUTES_NAMES.plannedSubscriptionDetails, params: { id: item.subscriptionId } });
    return;
  }
  if (item.kind === 'loan') {
    router.push({ name: ROUTES_NAMES.loanDetail, params: { id: item.loanId } });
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
    if (openId !== latestOpenId) return;
    notifyMutationError({ error, fallbackKey: 'calendar.notifications.transferLoadFailed' });
    if (!isHandledByApiClient({ error }) && !isNotFoundError(error)) {
      captureException({ error, context: { source: 'calendarOpenTransfer', transactionId: transaction.id } });
    }
    return;
  }
  if (openId !== latestOpenId) return;
  handleRecordClick([transaction, legs.find((leg) => leg.id !== transaction.id)]);
};

const actionsItem = ref<CalendarItem | null>(null);
const isActionsDialogOpen = ref(false);

const openActions = ({ item }: { item: CalendarItem }) => {
  latestOpenId += 1;
  actionsItem.value = item;
  isActionsDialogOpen.value = true;
};

const selectItem = ({ item }: { item: CalendarItem }) => {
  if (isMobile.value && item.kind !== 'posted' && item.kind !== 'loan') {
    openActions({ item });
    return;
  }
  openDetails({ item });
};

const pendingConfirmation = ref<CalendarConfirmation | null>(null);
const isConfirmOpen = ref(false);

const askToConfirm = (confirmation: CalendarConfirmation) => {
  latestOpenId += 1;
  pendingConfirmation.value = confirmation;
  isConfirmOpen.value = true;
};

const runConfirmed = (confirmation: CalendarConfirmation) => {
  const { item, action } = confirmation;
  pendingAction.value = { key: item.key, action };
  if (confirmation.action === 'mark-paid') {
    confirmPlanMutation.mutate({ plan: confirmation.item.transaction });
    return;
  }
  if (item.kind !== 'recurring' || !item.periodId) return;
  const period = { id: item.subscriptionId, periodId: item.periodId };
  if (confirmation.action === 'skip') skipMutation.mutate(period);
  else linkMutation.mutate({ ...period, transactionId: confirmation.transaction.id });
};

const markPaid = ({ item }: { item: CalendarItem }) => {
  if (item.kind === 'planned') {
    askToConfirm({ action: 'mark-paid', item });
    return;
  }
  const subscription = item.kind === 'recurring' ? subscriptionsById.value[item.subscriptionId] : undefined;
  if (item.kind !== 'recurring' || !item.periodId || !subscription) return;
  latestOpenId += 1;
  pendingAction.value = { key: item.key, action: 'mark-paid' };
  markPaidDialogRef.value?.triggerPay({ subscription, periodId: item.periodId, alwaysConfirm: true });
};

const skip = ({ item }: { item: CalendarItem }) => {
  if (item.kind !== 'recurring') return;
  const isInstallment = subscriptionsById.value[item.subscriptionId]?.type === SUBSCRIPTION_TYPES.installment;
  askToConfirm({ action: 'skip', item, isInstallment });
};

const linkItem = ref<CalendarItem | null>(null);
const isPickTransactionOpen = ref(false);
const linkTransactionType = computed(() =>
  linkItem.value?.kind === 'recurring'
    ? subscriptionsById.value[linkItem.value.subscriptionId]?.transactionType
    : undefined,
);

const linkDescription = computed(() => {
  const item = linkItem.value;
  if (!item) return undefined;
  return t('calendar.confirm.link.pick', {
    name: item.name,
    date: formatDay({ day: itemDueDay({ item }) }),
  });
});

const startLink = ({ item }: { item: CalendarItem }) => {
  latestOpenId += 1;
  linkItem.value = item;
  isPickTransactionOpen.value = true;
};

const onPickTransaction = (transaction: TransactionModel) => {
  const item = linkItem.value;
  if (item) nextTick(() => askToConfirm({ action: 'link', item, transaction }));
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
    <!-- The feed keeps its own scroll position when days are added or the strip resizes; browser scroll anchoring would shift it twice. -->
    <div
      class="@container/calendar grid gap-3 [overflow-anchor:none]"
      :style="{ '--calendar-pinned-header': `${pinnedHeaderHeight}px` }"
    >
      <DefineLoadError v-slot="{ message, retry }">
        <div class="text-muted-foreground flex min-w-0 items-center justify-between gap-3 text-sm">
          <span class="flex min-w-0 items-center gap-1.5">
            <CircleAlertIcon class="size-4 shrink-0" />
            {{ message }}
          </span>
          <Button variant="outline" size="sm" class="shrink-0" @click="retry">
            {{ $t('common.actions.retry') }}
          </Button>
        </div>
      </DefineLoadError>
      <DefineFeedSkeleton>
        <div class="flex h-48 shrink-0 flex-col gap-3 overflow-hidden" aria-hidden="true">
          <span class="bg-muted h-5 w-32 animate-pulse rounded" />
          <div v-for="index in FEED_SKELETON_ROWS" :key="index" class="flex items-center gap-2 py-1.5">
            <span class="bg-muted size-6 shrink-0 animate-pulse rounded-full" />
            <span class="bg-muted h-4 flex-1 animate-pulse rounded" />
            <span class="bg-muted h-4 w-16 animate-pulse rounded" />
          </div>
        </div>
      </DefineFeedSkeleton>
      <DefinePanelContent>
        <div class="flex flex-col gap-4">
          <AttentionSection
            v-if="attentionCount > 0"
            v-model:open="isAttentionOpen"
            :overdue-items="overdueAttentionItems"
            :low-balance-entries="lowBalanceEntries"
            @select-overdue="(item) => selectOverdue({ item })"
            @select-low-balance="(entry) => selectLowBalance({ entry })"
          />
          <DayPanel
            :day-key="selectedDayKey"
            :today-key="todayKey"
            :items="selectedDayItems"
            :events="selectedDayEvents"
            :show-balance="layers.expectedBalance"
            :balance="selectedDayBalance"
            :currency-code="displayCurrencyCode"
            :base-currency-code="baseCurrencyCode"
            :is-balance-alarming="isBalanceAlarming"
            :is-balance-loading="isBalanceLoading"
            :is-items-loading="isItemsLoading || isEventsLoading"
            :scope-label="scopeLabel"
            :show-actions="!isMobile"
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
        ref="pageHeaderRef"
        :class="
          cn(
            'flex min-w-0 items-center',
            isNarrow ? 'gap-0.5' : 'flex-wrap gap-x-3 gap-y-2',
            isNarrow && 'bg-background -my-2 py-2 max-md:-mx-4 max-md:px-4',
            isNarrow && 'sticky top-(--header-height) z-20',
          )
        "
      >
        <div v-if="isNarrow" class="flex min-w-0 flex-1 items-center gap-0.5">
          <h1 class="min-w-0 flex-1 truncate text-lg font-bold tracking-tight first-letter:uppercase">
            {{ monthName }}
            <span v-if="!isCurrentYear" class="text-muted-foreground font-semibold">{{ yearLabel }}</span>
          </h1>
          <DesktopOnlyTooltip
            v-if="attentionCount > 0"
            :content="$t('calendar.attention.trigger', { count: attentionCount }, attentionCount)"
          >
            <Button
              variant="ghost"
              size="icon-sm"
              class="relative shrink-0"
              :aria-label="$t('calendar.attention.trigger', { count: attentionCount }, attentionCount)"
              @click="isAttentionSheetOpen = true"
            >
              <CircleAlertIcon class="text-destructive-text size-5" />
              <span
                class="bg-destructive text-destructive-foreground absolute top-0.5 right-0 min-w-4 rounded-full px-1 text-xs leading-4 font-bold tabular-nums"
              >
                {{ attentionCount }}
              </span>
            </Button>
          </DesktopOnlyTooltip>
          <Button
            variant="soft-primary"
            size="xs"
            class="shrink-0 rounded-full font-semibold"
            :disabled="isCurrentMonth && selectedDayKey === todayKey"
            @click="goToDay({ dayKey: todayKey })"
          >
            {{ $t('calendar.nav.today') }}
          </Button>
          <DesktopOnlyTooltip :content="$t(isWeekPeriod ? 'calendar.nav.previousWeek' : 'calendar.nav.previousMonth')">
            <Button
              variant="ghost-primary"
              size="icon-sm"
              class="shrink-0"
              :aria-label="$t(isWeekPeriod ? 'calendar.nav.previousWeek' : 'calendar.nav.previousMonth')"
              @click="stepPeriod({ step: -1 })"
            >
              <ChevronLeftIcon class="size-5" />
            </Button>
          </DesktopOnlyTooltip>
          <DesktopOnlyTooltip :content="$t(isWeekPeriod ? 'calendar.nav.nextWeek' : 'calendar.nav.nextMonth')">
            <Button
              variant="ghost-primary"
              size="icon-sm"
              class="shrink-0"
              :aria-label="$t(isWeekPeriod ? 'calendar.nav.nextWeek' : 'calendar.nav.nextMonth')"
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
            cn(
              'flex min-w-0 items-center',
              isNarrow ? 'shrink-0 gap-0.5' : 'max-@2xl/calendar:w-full gap-2 @2xl/calendar:ml-auto',
            )
          "
        >
          <DesktopOnlyTooltip :content="$t('fields.accountMultiSelect.title')" :disabled="!isNarrow">
            <span
              :class="isNarrow ? 'inline-flex shrink-0' : 'min-w-0 flex-1 @2xl/calendar:w-56 @2xl/calendar:flex-none'"
            >
              <AccountMultiSelectField
                :model-value="selectedAccountIds"
                :class="isNarrow && 'w-auto!'"
                :size="isNarrow ? 'xs' : undefined"
                :trigger-class="isNarrow ? 'relative w-8 justify-center overflow-visible px-0' : undefined"
                :filter-accounts="isOfferedAccount"
                :placeholder="$t('calendar.scope.allAccounts')"
                @update:model-value="(ids) => (selectedAccountIds = ids as RecordId[])"
              >
                <template v-if="isNarrow" #trigger>
                  <WalletIcon class="size-4" />
                  <span class="sr-only">{{ $t('fields.accountMultiSelect.title') }}</span>
                  <span
                    v-if="selectedAccountIds.length"
                    class="bg-primary text-primary-foreground absolute -top-1.5 -right-1.5 min-w-4 rounded-full px-1 text-xs leading-4 font-bold tabular-nums"
                  >
                    {{ selectedAccountIds.length }}
                  </span>
                </template>
              </AccountMultiSelectField>
            </span>
          </DesktopOnlyTooltip>
          <CalendarSettings :compact="isNarrow" />
        </div>
      </header>

      <ErrorState
        v-if="isAccountsError && !accounts?.length"
        :message="$t('calendar.loadError')"
        @retry="accountsStore.refetchAccounts()"
      />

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
          <div v-if="!isNarrow" class="border-border flex min-w-0 items-center gap-4 border-b px-4 py-2.5">
            <dl class="flex min-w-0 flex-1 flex-wrap gap-x-8 gap-y-2">
              <div v-for="stat in summaryStats" :key="stat.key" class="min-w-0">
                <dt class="text-muted-foreground truncate text-xs font-medium tracking-wide uppercase">
                  {{ stat.label }}
                </dt>
                <dd v-if="stat.isLoading" class="bg-muted my-1 h-5 w-24 animate-pulse rounded" />
                <dd v-else :class="cn('text-lg font-bold whitespace-nowrap tabular-nums', stat.tone)">
                  {{ stat.value }}
                </dd>
              </div>
            </dl>

            <DesktopOnlyTooltip :content="$t('calendar.panel.toggle')">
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

          <div
            ref="stickyRef"
            :class="
              cn(
                'flex flex-1 flex-col',
                isNarrow &&
                  'bg-card border-border sticky top-[calc(var(--header-height)+var(--calendar-pinned-header))] z-10 border-b',
              )
            "
          >
            <div
              v-if="isTruncatedHintShown || isExcludedAccountsHintShown || isLoadHintShown"
              class="border-border text-muted-foreground flex flex-col gap-1 border-b px-4 py-2 text-sm"
            >
              <p v-if="isTruncatedHintShown">{{ $t('calendar.truncatedHint') }}</p>
              <p v-if="isExcludedAccountsHintShown">
                {{
                  $t('calendar.excludedAccountsHint', { count: excludedAccountIds.length }, excludedAccountIds.length)
                }}
              </p>
              <LoadError
                v-if="isLoadHintShown"
                :message="$t('calendar.secondaryLoadError')"
                :retry="retryFailedLoads"
              />
            </div>

            <MonthGrid
              class="flex-1"
              :days="gridDays"
              :month="visibleMonth"
              :items-by-day="itemsByDay"
              :events="visibleEvents"
              :balance-by-day="balanceByDay"
              :currency-code="displayCurrencyCode"
              :base-currency-code="baseCurrencyCode"
              :is-balance-alarming="isBalanceAlarming"
              :is-balance-loading="isBalanceLoading"
              :is-items-loading="isItemsLoading"
              :selected-day-key="selectedDayKey"
              :today-key="todayKey"
              :compact="isNarrow"
              :week-only="!isMonthOpen"
              @update:week-only="(weekOnly) => (isMonthOpen = !weekOnly)"
              @step="(step) => stepPeriod({ step })"
              @select="(dayKey) => goToDay({ dayKey })"
            />

            <dl v-if="isNarrow" class="border-border grid grid-cols-3 gap-3 border-t px-4 py-1">
              <div v-for="stat in compactSummaryStats" :key="stat.key" class="flex min-w-0 items-baseline gap-1">
                <dt class="text-muted-foreground min-w-0 truncate text-xs font-medium">{{ stat.label }}</dt>
                <dd
                  v-if="isItemsLoading"
                  class="bg-muted h-4 w-12 max-w-full shrink-0 animate-pulse self-center rounded"
                />
                <dd v-else :class="cn('max-w-full shrink-0 truncate text-sm font-bold tabular-nums', stat.tone)">
                  {{ stat.value }}
                </dd>
              </div>
            </dl>
          </div>

          <!-- Under the strip's z-10, so the open month panel sits above it. -->
          <Transition
            enter-active-class="transition-opacity duration-300"
            leave-active-class="transition-opacity duration-300"
            enter-from-class="opacity-0"
            leave-to-class="opacity-0"
          >
            <div
              v-if="isNarrow && isMonthOpen"
              class="fixed inset-0 z-9 touch-none bg-black/10 backdrop-blur-sm"
              aria-hidden="true"
              @click="isMonthOpen = false"
            />
          </Transition>

          <div
            v-if="isNarrow"
            ref="feedRef"
            :inert="isMonthOpen"
            class="flex flex-col gap-4 p-4"
            :style="{
              '--feed-sticky-offset': `${stickyHeight + pinnedHeaderHeight}px`,
              minHeight: feedMinHeight ? `${feedMinHeight}px` : undefined,
            }"
          >
            <div v-if="feedLoadedToKey" ref="feedStartRef" class="flex flex-col gap-4">
              <LoadError
                v-if="feedStartState === 'error'"
                :message="$t('calendar.feed.loadEarlierError')"
                :retry="retryFeed"
              />
              <div v-else-if="feedStartState === 'stalled'" class="flex justify-center">
                <Button variant="outline" size="sm" @click="loadEarlierFeed">
                  {{ $t('calendar.feed.loadEarlier') }}
                </Button>
              </div>
              <!-- Tall, so a fast scroll up lands on placeholder rows while earlier months load. -->
              <template v-else>
                <FeedSkeleton v-for="index in FEED_EARLIER_SKELETON_BLOCKS" :key="index" />
              </template>
            </div>

            <DayPanel
              v-for="(dayKey, index) in feedDayKeys"
              :key="dayKey"
              :data-day-key="dayKey"
              variant="feed"
              :day-key="dayKey"
              :today-key="todayKey"
              :items="feedItemsByDay.get(dayKey) ?? NO_FEED_ITEMS"
              :events="feedEventsByDay.get(dayKey) ?? NO_FEED_EVENTS"
              :balance="null"
              :currency-code="displayCurrencyCode"
              :base-currency-code="baseCurrencyCode"
              :is-balance-alarming="isBalanceAlarming"
              :is-balance-loading="false"
              :is-items-loading="false"
              :scope-label="scopeLabel"
              :show-actions="!isMobile"
              :pending-action="isActionPending ? pendingAction : null"
              @select-item="(item) => selectItem({ item })"
              @mark-paid="(item) => markPaid({ item })"
              @skip="(item) => skip({ item })"
              @link="(item) => startLink({ item })"
            />

            <LoadError v-if="isFeedError" :message="$t('calendar.secondaryLoadError')" :retry="retryFeed" />
            <FeedSkeleton v-else-if="!feedLoadedToKey || isFeedLoadingMore" />
            <div v-else-if="hasMoreFeed" ref="feedEndRef" class="flex justify-center">
              <Button v-if="isFeedAutoLoadStalled" variant="outline" size="sm" @click="loadMoreFeed">
                {{ $t('calendar.feed.loadMore') }}
              </Button>
            </div>
            <!-- Room below the last day, so any day can scroll up to the strip. -->
            <div class="h-[calc(100dvh-var(--feed-sticky-offset))] shrink-0" aria-hidden="true" />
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
          @select-overdue="(item) => selectOverdue({ item })"
          @select-low-balance="(entry) => selectLowBalance({ entry })"
        />
      </ResponsiveDialog>

      <ItemActionsDialog
        v-model:open="isActionsDialogOpen"
        :item="actionsItem"
        :is-action-pending="isActionPending"
        @mark-paid="(item) => nextTick(() => markPaid({ item }))"
        @skip="(item) => nextTick(() => skip({ item }))"
        @link="(item) => nextTick(() => startLink({ item }))"
        @open-details="(item) => nextTick(() => openDetails({ item }))"
      />

      <SubscriptionMarkPaidDialog ref="markPaidDialogRef" />

      <PickTransactionDialog
        v-model:open="isPickTransactionOpen"
        :transaction-type="linkTransactionType"
        :description="linkDescription"
        @select="onPickTransaction"
      />

      <ActionConfirmDialog v-model:open="isConfirmOpen" :confirmation="pendingConfirmation" @confirm="runConfirmed" />

      <TransactionDetailsModal v-model:open="isDialogVisible" :mobile="isMobile">
        <ManageTransactionDialogContent v-bind="dialogProps" @close-modal="closeDialog" />
      </TransactionDetailsModal>
    </div>
  </PageWrapper>
</template>
