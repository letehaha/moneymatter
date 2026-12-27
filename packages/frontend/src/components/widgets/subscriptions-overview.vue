<script lang="ts" setup>
import { type SubscriptionListItem, loadSubscriptionsSummary } from '@/api/subscriptions';
import type { DashboardWidgetConfig } from '@/api/user-settings';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { toDayKey } from '@/common/utils/date';
import { useExchangeRates } from '@/composable/data-queries/currencies';
import { useLoansById, useUpcomingLoanPayments } from '@/composable/data-queries/loans';
import { useSubscriptionsList } from '@/composable/data-queries/subscriptions';
import { useFormatCurrency } from '@/composable/formatters';
import { useAnimatedNumber } from '@/composable/use-animated-number';
import { useCurrencyNotConnectedNotification } from '@/composable/use-currency-not-connected-notification';
import { useDateLocale } from '@/composable/use-date-locale';
import BrandLogo from '@/components/common/brand-logo.vue';
import LoanLogo from '@/components/common/loan-logo.vue';
import { toEntityLogoDisplayProps } from '@/components/common/logo-selection';
import { buttonVariants } from '@/components/lib/ui/button';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { maskAmountText } from '@/js/helpers/formatters';
import { cn } from '@/lib/utils';
import { ROUTES_NAMES } from '@/routes/constants';
import { useCurrenciesStore, useRootStore } from '@/stores';
import { nextLoanPayments } from '@/pages/planned/subscriptions/recurring-rows';
import {
  type SubscriptionDueStatus,
  daysUntilDue,
  getSubscriptionDueStatus,
  isDueSoon,
} from '@/pages/planned/subscriptions/subscription-due-status';
import {
  getPercentOfIncomeColorClass,
  getTransactionTypePrefix,
  getTransactionTypeStyles,
  isSubscriptionTypeFilter,
} from '@/pages/planned/subscriptions/utils';
import { DEFAULT_INCOME_LOOKBACK_MONTHS, type IncomeLookbackMonths, type TRANSACTION_TYPES } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { useElementVisibility, useNow, useScroll } from '@vueuse/core';
import { parseISO } from 'date-fns';
import { ArrowUpRightIcon, CheckIcon, CircleAlertIcon, CircleCheckIcon, RepeatIcon } from '@lucide/vue';
import { storeToRefs } from 'pinia';
import type { Ref } from 'vue';
import { computed, inject, ref, useTemplateRef } from 'vue';
import { useI18n } from 'vue-i18n';
import type { RouteLocationRaw } from 'vue-router';

import SubscriptionMarkPaidDialog from '@/pages/planned/subscriptions/components/subscription-mark-paid-dialog.vue';
import EmptyState from './components/empty-state.vue';
import ErrorState from './components/error-state.vue';
import SubscriptionsOverviewSkeleton from './skeletons/subscriptions-overview-skeleton.vue';
import SubscriptionsOverviewSettingsPopover from './components/subscriptions-overview-settings-popover.vue';
import UpcomingPaymentsStrip from './components/upcoming-payments-strip.vue';
import WidgetWrapper from './components/widget-wrapper.vue';
import { buildPaymentsStrip } from './upcoming-payments-strip';

const { t } = useI18n();

const { isAppInitialized } = storeToRefs(useRootStore());
const { baseCurrency } = storeToRefs(useCurrenciesStore());
const { formatBaseCurrency, formatAmountByCurrencyCode } = useFormatCurrency();
const { convert, isPlaceholderData: isRatesPlaceholder } = useExchangeRates();
const { format } = useDateLocale();
const widgetConfigRef = inject<Ref<DashboardWidgetConfig> | null>('dashboard-widget-config', null);

const isOnDashboard = computed(() => !!widgetConfigRef?.value);
const widgetType = computed(() => {
  const cfg = widgetConfigRef?.value?.config;
  return (cfg?.type as string) || undefined;
});

const showStrip = computed(() => widgetConfigRef?.value?.config?.showStrip !== false);

const widgetLookbackMonths = computed<IncomeLookbackMonths>(() => {
  const cfg = widgetConfigRef?.value?.config;
  const raw = cfg?.lookbackMonths as number | undefined;
  return raw === 1 || raw === 3 || raw === 6 || raw === 12 ? raw : DEFAULT_INCOME_LOOKBACK_MONTHS;
});

const TITLE_KEYS: Record<string, string> = {
  subscription: 'dashboard.widgets.subscriptions.titleSubscriptions',
  bill: 'dashboard.widgets.subscriptions.titleBills',
  installment: 'dashboard.widgets.subscriptions.titleInstallments',
};
const widgetTitle = computed(() => t(TITLE_KEYS[widgetType.value ?? ''] ?? 'dashboard.widgets.subscriptions.titleAll'));

const percentOfIncomeColorClass = computed(() =>
  getPercentOfIncomeColorClass({
    percent: summary.value?.percentOfIncome,
    type: isSubscriptionTypeFilter(widgetType.value) ? widgetType.value : undefined,
  }),
);

const now = useNow({ interval: 60_000 });

const {
  data: summary,
  isFetching: isSummaryFetching,
  isError: isSummaryError,
  error: summaryError,
  refetch: refetchSummary,
} = useQuery({
  queryKey: computed(() => [
    ...VUE_QUERY_CACHE_KEYS.subscriptionsSummary,
    widgetType.value ?? 'all',
    widgetLookbackMonths.value,
    // The loans' share moves on once a payment's due date passes.
    toDayKey({ date: now.value }),
  ]),
  queryFn: () =>
    loadSubscriptionsSummary({
      type: widgetType.value,
      lookbackMonths: widgetLookbackMonths.value,
      includeLoans: true,
    }),
  staleTime: Infinity,
  enabled: isAppInitialized,
});

useCurrencyNotConnectedNotification({ error: summaryError });

const {
  list: subscriptions,
  isFetching: isSubscriptionsFetching,
  isPlaceholderData: isSubscriptionsPlaceholder,
  isError: isSubscriptionsError,
  refetch: refetchSubscriptions,
} = useSubscriptionsList({
  filter: computed(() => (widgetType.value ? { isActive: true, type: widgetType.value } : { isActive: true })),
  enabled: isAppInitialized,
});

// A loan has no recurring payment type, so a widget filtered by one leaves loans out.
const showsLoans = computed(() => !widgetType.value);
const isLoansEnabled = computed(() => isAppInitialized.value && showsLoans.value);
const {
  list: loadedLoanPayments,
  isLoading: isLoansLoading,
  isLoadingError: isLoansError,
  refetch: refetchLoans,
} = useUpcomingLoanPayments({ enabled: isLoansEnabled });
const loansById = useLoansById({ enabled: isLoansEnabled });
const loanPayments = computed(() => (showsLoans.value ? loadedLoanPayments.value : []));

const isFetching = computed(() => isSummaryFetching.value || isSubscriptionsFetching.value);
const isInitialLoading = computed(
  () =>
    (isFetching.value && !summary.value) ||
    isSubscriptionsPlaceholder.value ||
    isLoansLoading.value ||
    isRatesPlaceholder.value,
);
const isError = computed(
  () => isSummaryError.value || isSubscriptionsError.value || (showsLoans.value && isLoansError.value),
);
const retry = () => {
  void refetchSummary();
  void refetchSubscriptions();
  if (showsLoans.value) void refetchLoans();
};
const totalActiveCount = computed(() => {
  if (!summary.value) return 0;
  return summary.value.activeCount.expense + summary.value.activeCount.income;
});
const isEmpty = computed(() => !summary.value || totalActiveCount.value === 0);

const { displayValue: animatedMonthlyCost } = useAnimatedNumber({
  value: computed(() => summary.value?.estimatedMonthlyCost ?? 0),
});

const { displayValue: animatedMonthlyIncome } = useAnimatedNumber({
  value: computed(() => summary.value?.expectedMonthlyIncome ?? 0),
});

const headlineDisplay = computed(() =>
  summary.value && summary.value.activeCount.expense === 0
    ? maskAmountText({ text: `+${formatBaseCurrency(animatedMonthlyIncome.value)}` })
    : formatBaseCurrency(animatedMonthlyCost.value),
);

interface PaymentRow {
  id: string;
  name: string;
  dueDate: string;
  status: SubscriptionDueStatus;
  to: RouteLocationRaw;
  amountLabel: string;
  transactionType: TRANSACTION_TYPES;
  /** Null for a loan payment. */
  subscription: SubscriptionListItem | null;
}

const subscriptionRows = computed(() =>
  subscriptions.value.flatMap((sub): PaymentRow[] =>
    sub.nextDueDate
      ? [
          {
            id: sub.id,
            name: sub.name,
            dueDate: sub.nextDueDate,
            status: getSubscriptionDueStatus({ subscription: sub, now: now.value }),
            to: { name: ROUTES_NAMES.plannedSubscriptionDetails, params: { id: sub.id } },
            amountLabel: formatRowAmount({ sub }),
            transactionType: sub.transactionType,
            subscription: sub,
          },
        ]
      : [],
  ),
);

const loanRows = computed(() =>
  nextLoanPayments({ payments: loanPayments.value }).map(
    (payment): PaymentRow => ({
      id: payment.loanId,
      name: payment.name,
      dueDate: payment.date,
      status: isDueSoon({ dueDate: payment.date, now: now.value }) ? 'dueSoon' : null,
      to: { name: ROUTES_NAMES.loanDetail, params: { id: payment.loanId } },
      amountLabel: formatRowAmount({
        sub: { ...payment, expectedAmount: payment.amount, expectedCurrencyCode: payment.currencyCode },
      }),
      transactionType: payment.transactionType,
      subscription: null,
    }),
  ),
);

const rows = computed(() =>
  [...subscriptionRows.value, ...loanRows.value].sort((a, b) => {
    const aOverdue = a.status === 'overdue';
    const bOverdue = b.status === 'overdue';
    if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;
    return a.dueDate.localeCompare(b.dueDate);
  }),
);

const dueCount = computed(() => rows.value.filter((row) => row.status).length);
const overdueCount = computed(() => rows.value.filter((row) => row.status === 'overdue').length);

const CHIP_TONE_CLASSES: Record<NonNullable<SubscriptionDueStatus>, string> = {
  overdue: 'bg-destructive/10 text-destructive-text',
  dueSoon: 'bg-warning/10 text-warning-text',
};

const chipLabel = ({ status, dueDate }: { status: NonNullable<SubscriptionDueStatus>; dueDate: string }) => {
  if (status === 'dueSoon') return formatDueDate({ dueDate });
  const days = daysUntilDue({ dueDate, now: now.value });
  return days !== null && days < 0
    ? t('widgets.subscriptionsOverview.daysLate', { count: -days })
    : t('widgets.latestRecords.overdueBadge');
};

const formatDueDate = ({ dueDate }: { dueDate: string }) => format(parseISO(dueDate), 'MMM d');

const rowHint = ({ status, dueDate }: { status: SubscriptionDueStatus; dueDate: string }) => {
  if (status === 'overdue')
    return t('widgets.subscriptionsOverview.overdueHint', {
      date: formatDueDate({ dueDate }),
    });
  if (status === 'dueSoon') return t('widgets.subscriptionsOverview.dueSoonHint');
  return undefined;
};

const formatRowAmount = ({
  sub,
}: {
  sub: Pick<SubscriptionListItem, 'expectedAmount' | 'expectedCurrencyCode' | 'transactionType'>;
}) => {
  if (sub.expectedAmount == null) return '—';
  const amount = sub.expectedCurrencyCode
    ? formatAmountByCurrencyCode({ amount: sub.expectedAmount, currencyCode: sub.expectedCurrencyCode })
    : formatBaseCurrency(sub.expectedAmount);
  return maskAmountText({ text: `${getTransactionTypePrefix(sub.transactionType)}${amount}` });
};

const strip = computed(() =>
  buildPaymentsStrip({
    subscriptions: subscriptions.value,
    loanPayments: loanPayments.value,
    now: now.value,
    toBase: ({ amount, currencyCode }) => {
      if (!currencyCode) return amount;
      const base = baseCurrency.value?.currencyCode;
      return base ? convert({ amount, from: currencyCode, to: base }) : null;
    },
  }),
);

const scrollAreaRef = useTemplateRef<InstanceType<typeof ScrollArea>>('scrollAreaRef');
const scrollRef = computed<HTMLElement | null>(() => scrollAreaRef.value?.viewportRef?.viewportElement ?? null);
const headlineRef = useTemplateRef<HTMLElement>('headlineRef');
const { arrivedState } = useScroll(scrollRef);
const isHeadlineVisible = useElementVisibility(headlineRef, {
  scrollTarget: scrollRef,
  initialValue: true,
});
const showHeaderHeadline = computed(() => !!headlineRef.value && !isHeadlineVisible.value);

const markPaidRef = ref<InstanceType<typeof SubscriptionMarkPaidDialog>>();
const isMarkingPaid = computed(() => markPaidRef.value?.isPending ?? false);

function payPeriod({ subscription }: { subscription: SubscriptionListItem }) {
  if (!subscription.currentPeriod) return;
  markPaidRef.value?.triggerPay({
    subscription,
    periodId: subscription.currentPeriod.id,
  });
}
</script>

<template>
  <WidgetWrapper class="max-md:max-h-96" :is-fetching="isFetching">
    <template #title> {{ widgetTitle }} </template>
    <template v-if="isOnDashboard" #action>
      <span
        :aria-hidden="!showHeaderHeadline"
        :class="
          cn(
            'mr-1 text-sm font-semibold tabular-nums transition-opacity',
            showHeaderHeadline ? 'opacity-100' : 'pointer-events-none opacity-0',
          )
        "
      >
        {{ headlineDisplay }}
      </span>

      <DesktopOnlyTooltip v-if="!isEmpty && !isInitialLoading" :content="$t('common.actions.viewAll')">
        <span class="inline-flex">
          <router-link
            :class="
              buttonVariants({
                variant: 'ghost',
                size: 'icon-sm',
                class: 'text-muted-foreground',
              })
            "
            :to="{ name: ROUTES_NAMES.plannedSubscriptions }"
            :aria-label="$t('common.actions.viewAll')"
          >
            <ArrowUpRightIcon class="size-4" />
          </router-link>
        </span>
      </DesktopOnlyTooltip>

      <SubscriptionsOverviewSettingsPopover />
    </template>

    <template v-if="isError">
      <ErrorState :message="$t('widgets.subscriptionsOverview.loadFailed')" @retry="retry" />
    </template>

    <template v-else-if="isInitialLoading">
      <SubscriptionsOverviewSkeleton />
    </template>

    <template v-else-if="isEmpty && !isFetching">
      <EmptyState>
        <RepeatIcon class="size-32" />
      </EmptyState>
    </template>

    <ScrollArea
      v-else
      ref="scrollAreaRef"
      :class="
        cn(
          '-mx-2 min-h-0 flex-1',
          !arrivedState.bottom && 'mask-[linear-gradient(to_bottom,black_calc(100%-1.75rem),transparent)]',
        )
      "
      viewport-class="px-2 md:overscroll-contain-if-scrollable"
    >
      <div v-if="summary && totalActiveCount > 0" class="pb-2.5">
        <template v-if="summary.activeCount.expense > 0">
          <p ref="headlineRef" class="flex flex-wrap items-baseline gap-x-2 text-2xl font-bold tracking-tight">
            {{ headlineDisplay }}
            <span v-if="summary.percentOfIncome !== null" :class="[percentOfIncomeColorClass, 'text-sm font-normal']">
              {{
                $t('dashboard.widgets.subscriptions.percentOfIncome', {
                  percent: summary.percentOfIncome,
                })
              }}
            </span>
          </p>
          <p class="text-muted-foreground mt-0.5 text-xs">
            {{
              t('dashboard.widgets.subscriptions.activeSummary', {
                count: summary.activeCount.expense,
              })
            }}
            &middot; ~{{ formatBaseCurrency(summary.projectedYearlyCost)
            }}{{ t('dashboard.widgets.subscriptions.perYear') }}
          </p>
          <i18n-t
            v-if="summary.activeCount.income > 0"
            keypath="dashboard.widgets.subscriptions.incomeSummary"
            tag="p"
            class="text-muted-foreground mt-0.5 text-xs"
          >
            <template #amount>
              <span class="text-app-income-color font-medium">
                {{ maskAmountText({ text: `+${formatBaseCurrency(summary.expectedMonthlyIncome)}` }) }}
              </span>
            </template>
            <template #count>{{ summary.activeCount.income }}</template>
          </i18n-t>
        </template>

        <template v-else>
          <p ref="headlineRef" class="text-app-income-color text-2xl font-bold tracking-tight">
            {{ headlineDisplay }}
          </p>
          <p class="text-muted-foreground mt-0.5 text-xs">
            {{
              t('dashboard.widgets.subscriptions.activeSummary', {
                count: summary.activeCount.income,
              })
            }}
          </p>
        </template>
      </div>

      <UpcomingPaymentsStrip v-if="showStrip" :days="strip.days" :total-outflow="strip.totalOutflow" />

      <div
        class="border-border/60 text-muted-foreground flex items-center justify-between gap-2 border-t pt-2 pb-1 text-xs"
      >
        <span class="font-semibold tracking-wide uppercase">{{ $t('widgets.subscriptionsOverview.listTitle') }}</span>
        <span v-if="overdueCount > 0" class="text-destructive-text inline-flex items-center gap-1 font-medium">
          <CircleAlertIcon class="size-3.5" />
          {{ $t('widgets.subscriptionsOverview.overdueCount', { count: overdueCount }) }}
        </span>
        <span v-else-if="dueCount > 0" class="text-warning-text inline-flex items-center gap-1 font-medium">
          <CircleAlertIcon class="size-3.5" />
          {{ $t('widgets.subscriptionsOverview.dueCount', { count: dueCount }) }}
        </span>
        <span v-else class="text-app-income-color inline-flex items-center gap-1 font-medium">
          <CircleCheckIcon class="size-3.5" />
          {{ $t('widgets.subscriptionsOverview.nothingDue') }}
        </span>
      </div>

      <div class="-mx-2 flex flex-col gap-0.5">
        <DesktopOnlyTooltip
          v-for="{ id, name, dueDate, status, to, amountLabel, transactionType, subscription } in rows"
          :key="id"
          :content="rowHint({ status, dueDate })"
          :disabled="!status"
        >
          <div class="hover:bg-hover relative flex h-9 items-center gap-2.5 rounded-md px-2 transition-colors">
            <BrandLogo
              v-if="subscription"
              v-bind="toEntityLogoDisplayProps(subscription)"
              :name="name"
              class="size-5 shrink-0"
            />
            <LoanLogo v-else-if="loansById[id]" :loan="loansById[id]" class="size-5 shrink-0" />
            <span v-else class="size-5 shrink-0" />
            <router-link
              :to="to"
              class="flex min-w-0 flex-1 items-center gap-2 text-sm font-medium after:absolute after:inset-0"
            >
              <span class="truncate">
                {{ name }}
                <span v-if="!status" class="text-muted-foreground ml-1 text-xs font-normal">
                  {{ formatDueDate({ dueDate }) }}
                </span>
              </span>
              <span
                v-if="status"
                :class="
                  cn('shrink-0 rounded px-1.5 py-0.5 text-xs leading-none font-medium', CHIP_TONE_CLASSES[status])
                "
              >
                {{ chipLabel({ status, dueDate }) }}
              </span>
              <span v-if="status" class="sr-only">{{ rowHint({ status, dueDate }) }}</span>
            </router-link>
            <span class="text-amount shrink-0 text-sm" :class="getTransactionTypeStyles(transactionType, '')">
              {{ amountLabel }}
            </span>
            <UiButton
              v-if="status && subscription?.currentPeriod"
              variant="soft-success"
              size="icon-sm"
              class="relative z-10 size-6 shrink-0"
              :aria-label="$t('widgets.subscriptionsOverview.payAction')"
              :disabled="isMarkingPaid"
              @click="payPeriod({ subscription })"
            >
              <CheckIcon class="size-3.5" />
            </UiButton>
          </div>
        </DesktopOnlyTooltip>
      </div>
    </ScrollArea>
  </WidgetWrapper>

  <!-- Mark paid dialog — rendered outside WidgetWrapper to avoid stacking context clipping -->
  <SubscriptionMarkPaidDialog ref="markPaidRef" />
</template>
