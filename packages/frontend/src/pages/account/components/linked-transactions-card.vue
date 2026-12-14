<script setup lang="ts">
import { getAssetLinkedTotals } from '@/api/accounts';
import { editTransaction, loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/common/dropdown-menu';
import { Button } from '@/components/lib/ui/button';
import type { DateSelectorPreset } from '@/components/lib/ui/date-selector';
import { useNotificationCenter } from '@/components/notification-center';
import TransactionsList from '@/components/transactions-list/transactions-list.vue';
import { useFormatCurrency } from '@/composable';
import { useEarliestTransactionDate } from '@/composable/data-queries/earliest-transaction-date';
import { type Period, getPayPeriod } from '@/composable/use-period-navigation';
import { extractApiErrorMessage, isApiErrorWithCode, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { cn } from '@/lib/utils';
import PeriodSelector from '@/pages/analytics/subpages/cash-flow/components/period-selector.vue';
import { API_ERROR_CODES, type AccountModel, type TransactionModel } from '@bt/shared/types';
import { ArrowLeftRightIcon, ExternalLinkIcon, Loader2Icon, MoreVerticalIcon, UnlinkIcon } from '@lucide/vue';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { useElementVisibility } from '@vueuse/core';
import { endOfDay, endOfYear, startOfDay, startOfYear, subMonths, subYears } from 'date-fns';
import { computed, ref, watch, watchEffect } from 'vue';
import { useI18n } from 'vue-i18n';

const PAGE_SIZE = 20;
const DEFAULT_PERIOD_MONTHS = 12;
const FIVE_YEARS_IN_MONTHS = 60;
const ALL_TIME_FALLBACK_START = new Date(2000, 0, 1);

const props = defineProps<{
  /** The asset's or vehicle's account. */
  account: AccountModel;
  /** No card frame or title, for a parent that frames it (e.g. a tab). */
  bare?: boolean;
}>();

const { t } = useI18n();
const queryClient = useQueryClient();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const { formatSignedWholeOrCompactAmount, formatAmountByCurrencyCode } = useFormatCurrency();

const lastMonths =
  ({ count }: { count: number }) =>
  (): Period => {
    const current = getPayPeriod({ date: new Date() });
    return { from: subMonths(current.from, count - 1), to: current.to };
  };

const period = ref<Period>(lastMonths({ count: DEFAULT_PERIOD_MONTHS })());
const { earliestDate } = useEarliestTransactionDate();
const presets = computed<DateSelectorPreset[]>(() => [
  { label: t('pages.account.linkedTransactions.periods.currentMonth'), getValue: lastMonths({ count: 1 }) },
  {
    label: t('pages.account.linkedTransactions.periods.last12Months'),
    getValue: lastMonths({ count: DEFAULT_PERIOD_MONTHS }),
  },
  {
    label: t('pages.account.linkedTransactions.periods.thisYear'),
    getValue: () => ({ from: startOfYear(new Date()), to: endOfYear(new Date()) }),
  },
  {
    label: t('pages.account.linkedTransactions.periods.previousYear'),
    getValue: () => {
      const previousYear = subYears(new Date(), 1);
      return { from: startOfYear(previousYear), to: endOfYear(previousYear) };
    },
  },
  {
    label: t('pages.account.linkedTransactions.periods.last5Years'),
    getValue: lastMonths({ count: FIVE_YEARS_IN_MONTHS }),
  },
  {
    label: t('pages.account.linkedTransactions.periods.allTime'),
    getValue: () => ({ from: earliestDate.value ?? ALL_TIME_FALLBACK_START, to: endOfDay(new Date()) }),
  },
]);
// Whole local days: an arrow step can hand back a period that starts or ends mid-day.
const range = computed(() => ({
  from: startOfDay(period.value.from).toISOString(),
  to: endOfDay(period.value.to).toISOString(),
}));

const totalsQuery = useQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.assetLinkedTotals, props.account.id, range.value]),
  queryFn: () => getAssetLinkedTotals({ id: props.account.id, ...range.value }),
});
const totals = computed(() => totalsQuery.data.value);
const signed = ({ amount }: { amount: number }) =>
  formatSignedWholeOrCompactAmount({ amount, currencyCode: totals.value!.currencyCode });
const toneClass = ({ amount }: { amount: number }) => {
  if (amount > 0) return 'text-app-income-color';
  if (amount < 0) return 'text-app-expense-color';
  return undefined;
};

const { data, isPending, isError, isFetchNextPageError, hasNextPage, isFetchingNextPage, fetchNextPage, refetch } =
  useInfiniteQuery({
    queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.linkedAssetTransactions, props.account.id, range.value]),
    queryFn: ({ pageParam }) =>
      loadTransactions({
        linkedAssetId: props.account.id,
        ...range.value,
        limit: PAGE_SIZE,
        offset: pageParam * PAGE_SIZE,
      }),
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => (lastPage.length < PAGE_SIZE ? undefined : pages.length),
  });

const transactions = computed(() => data.value?.pages.flat() ?? []);

// Never fetch from the observer callback alone: a short page leaves the sentinel on screen and the observer stays silent.
const sentinelRef = ref<HTMLElement | null>(null);
const isSentinelVisible = useElementVisibility(sentinelRef);
// The flag keeps its last value once the sentinel unmounts, which would fetch a page early for the next period.
watch(sentinelRef, (sentinel) => {
  if (!sentinel) isSentinelVisible.value = false;
});
watchEffect(() => {
  if (isSentinelVisible.value && hasNextPage.value && !isFetchingNextPage.value && !isFetchNextPageError.value) {
    fetchNextPage();
  }
});
const rowClass = ({ tx }: { tx: TransactionModel }) =>
  tx.excludeFromAssetTotals || tx.isPlanned ? 'opacity-60' : undefined;

const updateRow = useMutation({
  mutationFn: editTransaction,
  onSuccess: () => queryClient.invalidateQueries({ queryKey: [VUE_QUERY_GLOBAL_PREFIXES.transactionChange] }),
});

const notifyUpdateError = ({ error, operation }: { error: unknown; operation: 'setCounted' | 'unlink' }) => {
  if (isHandledByApiClient({ error })) return;
  if (isApiErrorWithCode(error, API_ERROR_CODES.validationError)) {
    addErrorNotification(extractApiErrorMessage(error) || t('pages.account.linkedTransactions.updateError'));
    return;
  }
  captureException({ error, context: { flow: 'linked-transactions', operation } });
  addErrorNotification(t('pages.account.linkedTransactions.updateError'));
};

const setCounted = async ({ tx, counted }: { tx: TransactionModel; counted: boolean }) => {
  try {
    await updateRow.mutateAsync({ txId: tx.id, excludeFromAssetTotals: !counted });
    addSuccessNotification(t('pages.account.linkedTransactions.countedUpdated'));
  } catch (error) {
    notifyUpdateError({ error, operation: 'setCounted' });
  }
};

const unlink = async ({ tx }: { tx: TransactionModel }) => {
  try {
    await updateRow.mutateAsync({ txId: tx.id, linkedAssetId: null });
    addSuccessNotification(t('pages.account.linkedTransactions.unlinked'));
  } catch (error) {
    notifyUpdateError({ error, operation: 'unlink' });
  }
};
</script>

<template>
  <section
    :class="['@container/money', !bare && 'bg-card rounded-2xl border p-5 shadow-xs']"
    data-testid="linked-transactions-card"
  >
    <h3 v-if="!bare" class="mb-3 text-base font-semibold tracking-tight">
      {{ $t('pages.account.linkedTransactions.title') }}
    </h3>

    <div class="flex flex-wrap-reverse items-start justify-between gap-x-4 gap-y-3">
      <div class="w-full min-w-0 @md/money:w-auto">
        <div v-if="totalsQuery.isPending.value" class="bg-muted/30 h-13 animate-pulse rounded-lg @md/money:w-72"></div>
        <div
          v-else-if="totalsQuery.isError.value"
          class="flex flex-wrap items-center justify-between gap-2"
          role="alert"
        >
          <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedTransactions.loadError') }}</p>
          <Button variant="outline" size="sm" @click="totalsQuery.refetch()">{{ $t('common.actions.retry') }}</Button>
        </div>
        <dl v-else-if="totals" class="grid grid-cols-1 divide-y @md/money:flex @md/money:gap-10 @md/money:divide-y-0">
          <div class="flex items-baseline justify-between gap-3 py-2 @md/money:block @md/money:py-0">
            <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedTransactions.in') }}</dt>
            <dd :class="cn('text-lg font-medium tabular-nums', toneClass({ amount: totals.moneyIn }))">
              {{ signed({ amount: totals.moneyIn }) }}
            </dd>
          </div>
          <div class="flex items-baseline justify-between gap-3 py-2 @md/money:block @md/money:py-0">
            <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedTransactions.out') }}</dt>
            <dd :class="cn('text-lg font-medium tabular-nums', toneClass({ amount: totals.moneyOut }))">
              {{ signed({ amount: totals.moneyOut }) }}
            </dd>
          </div>
          <div
            class="flex items-baseline justify-between gap-3 py-2 @md/money:block @md/money:border-l @md/money:py-0 @md/money:pl-10"
          >
            <dt class="text-muted-foreground text-sm">{{ $t('pages.account.linkedTransactions.net') }}</dt>
            <dd :class="cn('text-lg font-bold tabular-nums', toneClass({ amount: totals.net }))">
              {{ signed({ amount: totals.net }) }}
            </dd>
          </div>
        </dl>
      </div>

      <PeriodSelector v-model="period" variant="solid" fluid :presets="presets" class="w-full @md/money:w-auto" />
    </div>

    <p v-if="totals" class="text-muted-foreground mt-3 text-sm">
      {{ $t('pages.account.linkedTransactions.note', { currency: totals.currencyCode }) }}
      <template v-if="totals.notCounted.count > 0">
        {{
          $t(
            'pages.account.linkedTransactions.notCounted',
            {
              count: totals.notCounted.count,
              amount: formatAmountByCurrencyCode({
                amount: totals.notCounted.amount,
                currencyCode: totals.currencyCode,
              }),
            },
            totals.notCounted.count,
          )
        }}
      </template>
    </p>

    <div class="mt-4 border-t pt-3">
      <div v-if="isPending" class="bg-muted/30 h-16 animate-pulse rounded-lg"></div>

      <div
        v-else-if="isError && !isFetchNextPageError"
        class="flex flex-wrap items-center justify-between gap-2"
        role="alert"
      >
        <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedTransactions.loadError') }}</p>
        <Button variant="outline" size="sm" @click="refetch()">{{ $t('common.actions.retry') }}</Button>
      </div>

      <div v-else-if="transactions.length === 0" class="flex flex-col items-center py-8 text-center">
        <div class="bg-muted mb-4 flex size-12 items-center justify-center rounded-full">
          <ArrowLeftRightIcon class="text-muted-foreground size-6" />
        </div>
        <h3 class="mb-2 text-lg font-semibold">{{ $t('pages.account.linkedTransactions.emptyTitle') }}</h3>
        <p class="text-muted-foreground max-w-md text-sm">{{ $t('pages.account.linkedTransactions.empty') }}</p>
      </div>

      <template v-else>
        <TransactionsList
          :transactions="transactions"
          :paginate="false"
          :row-class="rowClass"
          raw-list
          disable-grouping
          show-account
          hide-planned-marker
        >
          <template #row-trailing="{ tx, open }">
            <span v-if="tx.isPlanned" class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs">
              {{ $t('pages.account.linkedTransactions.plannedTag') }}
            </span>
            <span
              v-else-if="tx.excludeFromAssetTotals"
              class="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs"
            >
              {{ $t('pages.account.linkedTransactions.notCountedTag') }}
            </span>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  class="shrink-0"
                  :aria-label="$t('pages.account.linkedTransactions.rowActions')"
                >
                  <MoreVerticalIcon class="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-72">
                <DropdownMenuItem @select="open()">
                  <ExternalLinkIcon class="size-4" />
                  {{ $t('pages.account.linkedTransactions.openTransaction') }}
                </DropdownMenuItem>
                <DropdownMenuCheckboxItem
                  :model-value="!tx.excludeFromAssetTotals"
                  :disabled="tx.isPlanned || updateRow.isPending.value"
                  @update:model-value="(counted) => setCounted({ tx, counted: counted === true })"
                  @select.prevent
                >
                  <span>
                    <span class="block">{{ $t('pages.account.linkedTransactions.countIn') }}</span>
                    <span class="text-muted-foreground block text-xs">
                      {{ $t('pages.account.linkedTransactions.countInHint') }}
                    </span>
                  </span>
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  class="text-destructive-text focus:bg-destructive-text/10 focus:text-destructive-text"
                  :disabled="updateRow.isPending.value"
                  @select="unlink({ tx })"
                >
                  <UnlinkIcon class="size-4" />
                  {{ $t('pages.account.linkedTransactions.unlinkFrom', { asset: account.name }) }}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </template>
        </TransactionsList>
        <div v-if="isFetchNextPageError" class="mt-3 flex flex-wrap items-center justify-between gap-2" role="alert">
          <p class="text-destructive-text text-sm">{{ $t('pages.account.linkedTransactions.loadError') }}</p>
          <Button variant="outline" size="sm" @click="fetchNextPage()">{{ $t('common.actions.retry') }}</Button>
        </div>
        <div
          v-else-if="hasNextPage"
          ref="sentinelRef"
          role="status"
          :aria-label="$t('pages.account.linkedTransactions.loadingMore')"
          class="flex justify-center py-3"
          data-testid="linked-transactions-sentinel"
        >
          <Loader2Icon class="text-muted-foreground size-4 animate-spin" />
        </div>
      </template>
    </div>
  </section>
</template>
