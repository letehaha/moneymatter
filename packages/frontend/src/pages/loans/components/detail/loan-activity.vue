<template>
  <div>
    <template v-if="upcoming">
      <MonthSeparator :label="$t('loans.detail.activity.upcoming')" />
      <div class="flex items-center gap-3 px-2 py-2.5 opacity-60">
        <span
          class="border-muted-foreground flex size-8 shrink-0 items-center justify-center rounded-lg border border-dashed"
        >
          <CalendarIcon class="text-muted-foreground size-4" />
        </span>
        <span class="min-w-0 flex-1">
          <span class="block font-medium">{{ $t('loans.detail.activity.scheduledPayment') }}</span>
          <span class="text-muted-foreground block text-sm">{{ upcoming.dateLabel }}</span>
        </span>
        <span class="shrink-0 font-semibold tabular-nums">{{ upcoming.amount }}</span>
      </div>
    </template>

    <template v-for="group in groups" :key="group.key">
      <MonthSeparator :label="formatDate(group.month, 'LLLL')" :year="formatDate(group.month, 'yyyy')" />
      <template v-for="item in group.items" :key="item.key">
        <ActivityPaymentRow
          v-if="item.kind === 'payment'"
          :payment="item.payment"
          :currency-code="loan.currencyCode"
          :currency-meta="loan.currencyMeta"
          @open="openPayment"
        />
        <div v-else class="flex items-center gap-3 px-2 py-2.5">
          <span class="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full">
            <component :is="eventIcon({ event: item.event })" class="text-muted-foreground size-4" />
          </span>
          <span class="min-w-0 flex-1">
            <span class="block text-sm">{{ describeEvent({ event: item.event }) }}</span>
            <span class="text-muted-foreground block text-xs">{{ formatDate(item.date, 'MMM d') }}</span>
          </span>
        </div>
      </template>
    </template>

    <div v-if="isLoadingRows" role="status" :aria-label="$t('loans.detail.activity.loadingOlder')">
      <div v-for="i in SKELETON_ROWS" :key="i" class="flex items-center gap-3 px-2 py-2.5" aria-hidden="true">
        <div class="bg-muted size-8 animate-pulse rounded-lg" />
        <div class="flex-1 space-y-2">
          <div class="bg-muted h-3.5 w-36 animate-pulse rounded" />
          <div class="bg-muted h-3 w-14 animate-pulse rounded" />
        </div>
        <div class="space-y-2">
          <div class="bg-muted ml-auto h-3.5 w-20 animate-pulse rounded" />
          <div class="bg-muted h-3 w-28 animate-pulse rounded" />
        </div>
      </div>
    </div>

    <div v-if="showPaymentsError" class="flex items-center gap-3 px-2 py-3 text-sm">
      <span class="text-destructive-text">{{ $t('loans.detail.payments.loadError') }}</span>
      <UiButton variant="outline" size="xs" @click="retryPayments">{{ $t('loans.tryAgain') }}</UiButton>
    </div>

    <div v-else-if="paymentsQuery.hasNextPage.value" ref="sentinelRef" class="h-px" />

    <div v-if="isEmpty" class="flex flex-col items-center py-12 text-center">
      <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
        <HistoryIcon class="text-muted-foreground size-6" />
      </div>
      <h3 class="mb-2 text-lg font-semibold">{{ $t('loans.detail.activity.empty.title') }}</h3>
      <p class="text-muted-foreground max-w-md text-sm">{{ $t('loans.detail.activity.empty.description') }}</p>
    </div>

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
import { loadTransactions, loadTransactionsByTransferId } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { useNotificationCenter } from '@/components/notification-center';
import { getNextMonthlyPayment } from '@/common/utils/loan-payment';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { TRANSACTION_TYPES, type TransactionModel } from '@bt/shared/types';
import { CalendarIcon, HistoryIcon } from '@lucide/vue';
import { useInfiniteQuery } from '@tanstack/vue-query';
import { useIntersectionObserver } from '@vueuse/core';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

import { useLoanEventLabel } from '../../composables/use-loan-event-label';
import { type ActivityFilter, buildActivityGroups } from '../../utils/activity-timeline';
import { nextPaymentDate } from '../../utils/loan-schedule';
import LoanPaymentDialog from '../loan-payment-dialog/index.vue';
import ActivityPaymentRow from './activity-payment-row.vue';
import MonthSeparator from './month-separator.vue';

const PAGE_SIZE = 30;
const SKELETON_ROWS = 2;

const props = defineProps<{ loan: LoanApi; filter: ActivityFilter }>();

const { t } = useI18n();
const { format: formatDate } = useDateLocale();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { addErrorNotification } = useNotificationCenter();
const { accountsRecord } = storeToRefs(useAccountsStore());
const { describeEvent, eventIcon } = useLoanEventLabel({ currencyCode: () => props.loan.currencyCode });

const loanAccount = computed(() => accountsRecord.value[props.loan.id]);

// Loan legs only: the cash side of each payment is fetched per row.
const paymentsQuery = useInfiniteQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.loanAllPayments, props.loan.id] as const),
  queryFn: ({ pageParam }) =>
    loadTransactions({
      offset: pageParam * PAGE_SIZE,
      limit: PAGE_SIZE,
      accountIds: [props.loan.id],
      transactionType: TRANSACTION_TYPES.income,
    }),
  initialPageParam: 0,
  getNextPageParam: (lastPage, pages) => (lastPage.length < PAGE_SIZE ? undefined : pages.length),
  staleTime: 1000 * 60 * 5,
});

const payments = computed(() => paymentsQuery.data.value?.pages.flat() ?? []);
const isLoadingRows = computed(
  () => props.filter !== 'changes' && (paymentsQuery.isLoading.value || paymentsQuery.isFetchingNextPage.value),
);

const groups = computed(() =>
  buildActivityGroups({
    payments: payments.value,
    events: props.loan.loanDetails.events,
    filter: props.filter,
    hasMorePayments: paymentsQuery.hasNextPage.value,
  }),
);

const upcoming = computed(() => {
  const planned = getNextMonthlyPayment(props.loan);
  if (props.filter === 'changes' || props.loan.projection.isPaidOff || planned === null) return null;
  const date = nextPaymentDate({ paymentDayOfMonth: props.loan.loanDetails.paymentDayOfMonth, today: new Date() });
  if (!date) return null;
  return {
    dateLabel: formatDate(date, 'MMM d'),
    amount: formatAmountByCurrencyCode({ amount: planned, currencyCode: props.loan.currencyCode }),
  };
});

const showPaymentsError = computed(
  () => props.filter !== 'changes' && !!paymentsQuery.error.value && !paymentsQuery.isFetching.value,
);
const retryPayments = () =>
  paymentsQuery.isFetchNextPageError.value ? paymentsQuery.fetchNextPage() : paymentsQuery.refetch();

const isEmpty = computed(
  () => !isLoadingRows.value && !showPaymentsError.value && !upcoming.value && groups.value.length === 0,
);

const sentinelRef = ref<HTMLElement | null>(null);
useIntersectionObserver(sentinelRef, ([entry]) => {
  if (entry?.isIntersecting && paymentsQuery.hasNextPage.value && !paymentsQuery.isFetchingNextPage.value) {
    paymentsQuery.fetchNextPage();
  }
});

const isDialogOpen = ref(false);
const dialogLegs = ref<{ cashLeg: TransactionModel; loanLeg: TransactionModel } | null>(null);

const showDialog = ({ cashLeg, loanLeg }: { cashLeg: TransactionModel; loanLeg: TransactionModel }) => {
  dialogLegs.value = { cashLeg, loanLeg };
  isDialogOpen.value = true;
};

const openPayment = async ({
  loanLeg,
  cashLeg,
}: {
  loanLeg: TransactionModel;
  cashLeg: TransactionModel | undefined;
}) => {
  if (cashLeg) {
    showDialog({ cashLeg, loanLeg });
    return;
  }
  // An orphaned leg has no transferId: there is no cash leg to edit through the loan dialog.
  if (!loanLeg.transferId) {
    addErrorNotification(t('loans.detail.payments.loadError'));
    return;
  }
  try {
    const legs = await loadTransactionsByTransferId(loanLeg.transferId);
    const found = legs?.find((leg) => leg.id !== loanLeg.id);
    if (!found) {
      addErrorNotification(t('loans.detail.payments.loadError'));
      return;
    }
    showDialog({ cashLeg: found, loanLeg });
  } catch (error) {
    captureException({ error, context: { source: 'loanActivity', transferId: loanLeg.transferId } });
    addErrorNotification(t('loans.detail.payments.loadError'));
  }
};
</script>
