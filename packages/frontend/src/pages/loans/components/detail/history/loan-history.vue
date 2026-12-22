<template>
  <div class="@container/history flex flex-col gap-4">
    <div
      v-if="splitsQuery.isLoading.value"
      class="flex flex-col gap-4"
      role="status"
      :aria-label="$t('loans.detail.history.loading')"
    >
      <div class="flex justify-between gap-2" aria-hidden="true">
        <div class="bg-muted h-9 w-40 animate-pulse rounded-md" />
        <div class="bg-muted h-9 w-48 animate-pulse rounded-md" />
      </div>
      <div class="flex h-48 items-end gap-1 @lg/history:gap-2" aria-hidden="true">
        <div
          v-for="(height, index) in SKELETON_BARS"
          :key="index"
          class="bg-muted flex-1 animate-pulse rounded-t"
          :style="{ height: `${height}%` }"
        />
      </div>
    </div>

    <div v-else-if="splitsQuery.isError.value" class="flex flex-col items-center gap-4 py-12 text-center">
      <span class="text-destructive-text text-sm">{{ $t('loans.detail.history.loadError') }}</span>
      <UiButton variant="outline" size="sm" @click="splitsQuery.refetch()">{{ $t('loans.tryAgain') }}</UiButton>
    </div>

    <HistoryEmptyState
      v-else-if="splits.length === 0"
      ghost
      :title="$t('loans.detail.history.empty.noPayments.title')"
      :description="$t('loans.detail.history.empty.noPayments.description')"
    >
      <RecordPaymentButton v-if="!loan.projection.isPaidOff" :loan="loan" />
      <UiButton variant="outline" size="sm" @click="emit('link-payments')">
        <LinkIcon class="size-4" />
        {{ $t('loans.detail.activity.linkPayments') }}
      </UiButton>
    </HistoryEmptyState>

    <template v-else>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Tabs v-model="view">
          <TabsList class="h-9" :aria-label="$t('loans.detail.history.view.label')">
            <TabsTrigger value="bars" class="gap-1.5" :aria-label="$t('loans.detail.history.view.bars')">
              <ChartColumnIcon class="size-4" />
              <span class="hidden @md/history:inline">{{ $t('loans.detail.history.view.bars') }}</span>
            </TabsTrigger>
            <TabsTrigger value="trends" class="gap-1.5" :aria-label="$t('loans.detail.history.view.trends')">
              <TrendingUpIcon class="size-4" />
              <span class="hidden @md/history:inline">{{ $t('loans.detail.history.view.trends') }}</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div :class="pillTabsContainerVariants()" role="group" :aria-label="$t('loans.detail.history.periods.label')">
          <button
            v-for="range in quickRanges"
            :key="range.key"
            type="button"
            :aria-label="range.label"
            :aria-pressed="activeQuickRange === range.key"
            :class="quickRangeClass({ active: activeQuickRange === range.key })"
            @click="period = range.getValue()"
          >
            {{ range.short }}
          </button>
          <DateSelector v-model="period">
            <template #trigger="{ triggerText }">
              <button
                type="button"
                :aria-pressed="activeQuickRange === CUSTOM_RANGE"
                :class="cn(quickRangeClass({ active: activeQuickRange === CUSTOM_RANGE }), 'max-w-48 truncate')"
              >
                {{ activeQuickRange === CUSTOM_RANGE ? triggerText : $t('loans.detail.history.periods.short.custom') }}
              </button>
            </template>
          </DateSelector>
        </div>
      </div>

      <HistoryEmptyState v-if="!history" :title="emptyPeriodTitle" :description="emptyPeriodDescription">
        <UiButton variant="outline" size="sm" @click="period = allTime()">
          {{ $t('loans.detail.history.empty.noneInPeriod.showAllTime') }}
        </UiButton>
      </HistoryEmptyState>

      <HistoryEmptyState
        v-else-if="history.unsplit.length === history.payments.length"
        ghost
        :title="$t('loans.detail.history.empty.nothingSplit.title')"
        :description="
          $t(
            'loans.detail.history.empty.nothingSplit.description',
            { count: history.payments.length },
            history.payments.length,
          )
        "
      >
        <UiButton size="sm" @click="emit('review-unsplit')">
          {{ $t('loans.detail.history.unsplit.showNotSplit') }}
        </UiButton>
      </HistoryEmptyState>

      <template v-else>
        <div class="text-muted-foreground text-xs">{{ caption({ history }) }}</div>
        <HistoryBars
          v-if="view === 'bars'"
          :history="history"
          :currency-code="loan.currencyCode"
          :chart-label="$t('loans.detail.history.chartLabel', { caption: caption({ history }) })"
        />
        <HistoryTrends v-else :history="history" :currency-code="loan.currencyCode" />
        <HistoryNotes
          :history="history"
          :currency-code="loan.currencyCode"
          :show-drift="view === 'bars'"
          @split-payment="openSplit"
          @review-unsplit="emit('review-unsplit')"
        />
      </template>
    </template>

    <LoanPaymentDialog
      v-if="loanAccount && dialogLegs"
      v-model:open="isDialogOpen"
      :loan-account="loanAccount"
      :transaction="dialogLegs.cashLeg"
      :opposite-transaction="dialogLegs.loanLeg"
    />
  </div>
</template>

<script setup lang="ts">
import type { LoanApi } from '@/api/loans';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { DateSelector } from '@/components/lib/ui/date-selector';
import { pillTabsContainerVariants, pillTabsTriggerVariants } from '@/components/lib/ui/pill-tabs';
import { Tabs, TabsList, TabsTrigger } from '@/components/lib/ui/tabs';
import { useLoanPaymentSplits } from '@/composable/data-queries/loans';
import { useDateLocale } from '@/composable/use-date-locale';
import type { Period } from '@/composable/use-period-navigation';
import { cn } from '@/lib/utils';
import { useAccountsStore } from '@/stores';
import type { LoanPaymentSplitApi } from '@bt/shared/types';
import { ChartColumnIcon, LinkIcon, TrendingUpIcon } from '@lucide/vue';
import { endOfMonth, endOfYear, isSameDay, isSameYear, max, min, parseISO, startOfMonth, startOfYear } from 'date-fns';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { useOpenLoanPayment } from '../../../composables/use-open-loan-payment';
import { useSplitHistoryLabels } from '../../../composables/use-split-history-labels';
import { DEFAULT_HISTORY_MONTHS, buildSplitHistory, lastMonthsPeriod } from '../../../utils/split-history-buckets';
import LoanPaymentDialog from '../../loan-payment-dialog/index.vue';
import RecordPaymentButton from '../../record-payment-button.vue';
import HistoryBars from './history-bars.vue';
import HistoryEmptyState from './history-empty-state.vue';
import HistoryNotes from './history-notes.vue';
import HistoryTrends from './history-trends.vue';

const CUSTOM_RANGE = 'custom';
const YEAR_RANGES = [3, 5, 10];
const SKELETON_BARS = [44, 52, 48, 60, 56, 64, 58, 70, 66, 74, 72, 80];

const props = defineProps<{ loan: LoanApi }>();
const emit = defineEmits<{ 'review-unsplit': []; 'link-payments': [] }>();
const period = defineModel<Period>('period', { required: true });
const view = defineModel<'bars' | 'trends'>('view', { required: true });

const { t } = useI18n();
const { format } = useDateLocale();
const { caption } = useSplitHistoryLabels({ currencyCode: () => props.loan.currencyCode });
const { accountsRecord } = storeToRefs(useAccountsStore());
const loanAccount = computed(() => accountsRecord.value[props.loan.id]);

const splitsQuery = useLoanPaymentSplits({ loanId: computed(() => props.loan.id) });
const splits = computed(() => splitsQuery.data.value ?? []);

const firstPaymentDate = computed(() => {
  const dates = [
    parseISO(props.loan.loanDetails.startDate),
    ...(props.loan.firstPaymentAt ? [parseISO(props.loan.firstPaymentAt)] : []),
    ...(splits.value[0] ? [new Date(splits.value[0].time)] : []),
  ];
  return startOfMonth(min(dates));
});
const allTime = (): Period => {
  const lastPayment = splits.value.at(-1);
  return {
    from: firstPaymentDate.value,
    to: endOfMonth(max([new Date(), ...(lastPayment ? [new Date(lastPayment.time)] : [])])),
  };
};

const quickRanges = computed(() => [
  {
    key: 'ytd',
    short: t('loans.detail.history.periods.short.yearToDate'),
    label: t('loans.detail.history.periods.thisYear'),
    getValue: () => ({ from: startOfYear(new Date()), to: endOfYear(new Date()) }),
  },
  {
    key: '1y',
    short: t('loans.detail.history.periods.short.oneYear'),
    label: t('loans.detail.history.periods.last12Months'),
    getValue: () => lastMonthsPeriod({ count: DEFAULT_HISTORY_MONTHS }),
  },
  // A range reaching past the first payment would show the same as "All".
  ...YEAR_RANGES.filter((years) => lastMonthsPeriod({ count: years * 12 }).from > firstPaymentDate.value).map(
    (years) => ({
      key: `${years}y`,
      short: t('loans.detail.history.periods.short.years', { count: years }),
      label: t('loans.detail.history.periods.lastYears', { count: years }, years),
      getValue: () => lastMonthsPeriod({ count: years * 12 }),
    }),
  ),
  {
    key: 'all',
    short: t('loans.detail.history.periods.short.allTime'),
    label: t('loans.detail.history.periods.allTime'),
    getValue: allTime,
  },
]);

const activeQuickRange = computed(
  () =>
    quickRanges.value.find(({ getValue }) => {
      const range = getValue();
      return isSameDay(range.from, period.value.from) && isSameDay(range.to, period.value.to);
    })?.key ?? CUSTOM_RANGE,
);

const quickRangeClass = ({ active }: { active: boolean }) =>
  cn(
    pillTabsTriggerVariants(),
    active ? 'bg-card dark:bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
  );

const history = computed(() =>
  buildSplitHistory({
    payments: splits.value,
    events: props.loan.loanDetails.events,
    from: period.value.from,
    to: period.value.to,
  }),
);

const emptyPeriodTitle = computed(() => {
  const { from, to } = period.value;
  return t('loans.detail.history.empty.noneInPeriod.title', {
    from: format(from, isSameYear(from, to) ? 'MMM' : 'MMM yyyy'),
    to: format(to, 'MMM yyyy'),
  });
});

const emptyPeriodDescription = computed(() => {
  const first = splits.value[0];
  const last = splits.value.at(-1);
  if (!first || !last) return '';
  if (new Date(first.time) > period.value.to) {
    return t('loans.detail.history.empty.noneInPeriod.firstPayment', {
      period: format(new Date(first.time), 'MMM yyyy'),
    });
  }
  if (new Date(last.time) < period.value.from) {
    return t('loans.detail.history.empty.noneInPeriod.lastPayment', {
      period: format(new Date(last.time), 'MMM yyyy'),
    });
  }
  return '';
});

const { isDialogOpen, dialogLegs, openPayment } = useOpenLoanPayment();
const openSplit = ({ payment }: { payment: LoanPaymentSplitApi }) =>
  openPayment({ loanLegId: payment.id, transferId: payment.transferId });
</script>
