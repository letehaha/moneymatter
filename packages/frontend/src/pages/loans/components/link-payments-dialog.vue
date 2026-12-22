<script setup lang="ts">
import { type LoanApi, getLoanBalanceHistory } from '@/api/loans';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { utcDayKey } from '@/common/utils/date';
import { isLoanPaymentPreAnchor } from '@/common/utils/loan-payment';
import CurrencyChip from '@/components/common/currency-chip.vue';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import ResponsiveDialog from '@/components/common/responsive-dialog.vue';
import InputField from '@/components/fields/input-field.vue';
import { Button } from '@/components/lib/ui/button';
import { Callout } from '@/components/lib/ui/callout';
import { Checkbox } from '@/components/lib/ui/checkbox';
import RecordsFiltersDialog from '@/components/records-filters/filters-dialog.vue';
import RecordsFilters from '@/components/records-filters/index.vue';
import { useTransactionsWithFilters } from '@/components/records-filters/transactions-with-filters';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import TransactionRecord from '@/components/transactions-list/transaction-record.vue';
import { useLinkLoanPayments } from '@/composable/data-queries/loans';
import { useFormatCurrency } from '@/composable/formatters';
import { useDateLocale } from '@/composable/use-date-locale';
import { useShiftMultiSelect } from '@/composable/shift-multi-select';
import { useVirtualizedInfiniteScroll } from '@/composable/virtualized-infinite-scroll';
import { CUSTOM_BREAKPOINTS } from '@/composable/window-breakpoints';
import { ScrollArea } from '@/components/lib/ui/scroll-area';
import { isApiErrorWithCode } from '@/js/errors';
import { getCurrencyDecimals, roundToDecimals } from '@/js/helpers/currency-decimals';
import { estimateLinkInterests, estimateLinkPrincipals } from '@/common/utils/loan-principal-estimate';
import { captureException } from '@/lib/sentry';
import {
  API_ERROR_CODES,
  type LoanPaymentOverpayDetails,
  FILTER_OPERATION,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import { SearchXIcon } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';
import { parseISO } from 'date-fns';
import { useElementSize } from '@vueuse/core';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ open: boolean; loan: LoanApi }>();
const emit = defineEmits<{ 'update:open': [value: boolean]; 'edit-loan': [] }>();

const { t } = useI18n();
const { addNotification } = useNotificationCenter();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const linkMutation = useLinkLoanPayments();

const isOpen = computed({
  get: () => props.open,
  set: (value: boolean) => emit('update:open', value),
});

const pickedTransactionsIds = reactive<Set<string>>(new Set());
const { handleSelection, resetSelection, isShiftKeyPressed } = useShiftMultiSelect(pickedTransactionsIds);
const isTransactionsPicked = computed(() => pickedTransactionsIds.size > 0);

// The backend refuses split transactions (a loan payment is a transfer, which can't keep splits).
const hasSplits = (tx: { splits?: unknown[] }) => (tx.splits?.length ?? 0) > 0;

const pickTransaction = ({ value, index }: { value: boolean; index: number }) => {
  const items = flatTransactions.value;
  handleSelection(value, items[index]!.id, index, items, (v) => v.id);
  // A shift-click range may span split rows.
  for (const tx of items) if (hasSplits(tx)) pickedTransactionsIds.delete(tx.id);
};

// Cross-currency rows link at the full converted amount, so only same-currency rows take a principal.
const takesPrincipal = (tx: TransactionModel) =>
  pickedTransactionsIds.has(tx.id) && tx.currencyCode === props.loan.currencyCode;
const principalTxs = computed(() => flatTransactions.value.filter(takesPrincipal));
const principals = reactive<Record<string, number | null>>({});

const isBeforeAnchor = (tx: TransactionModel) =>
  isLoanPaymentPreAnchor({ paymentDate: tx.time, balanceAnchorDate: props.loan.loanDetails.balanceAnchorDate });
const isPrincipalInvalid = (tx: TransactionModel) => {
  const value = principals[tx.id];
  return value != null && (value < 0 || value > tx.amount);
};
// Rows before the balance-as-of date may stay empty: they link at the full amount.
const missingPrincipalCount = computed(
  () => principalTxs.value.filter((tx) => !isBeforeAnchor(tx) && principals[tx.id] == null).length,
);
const hasInvalidPrincipal = computed(() => principalTxs.value.some(isPrincipalInvalid));

const loanDecimals = computed(() =>
  getCurrencyDecimals({ code: props.loan.currencyCode, meta: props.loan.currencyMeta }),
);
const balanceHistoryQuery = useQuery({
  queryKey: computed(() => [...VUE_QUERY_CACHE_KEYS.loanBalanceHistory, props.loan.id] as const),
  queryFn: () => getLoanBalanceHistory({ id: props.loan.id }),
  enabled: computed(() => props.open),
  staleTime: 1000 * 60 * 5,
});

const principalRows = computed(() =>
  principalTxs.value.map((tx) => ({
    id: tx.id,
    date: utcDayKey({ date: tx.time }),
    amount: tx.amount,
    principal: principals[tx.id] ?? null,
  })),
);
const estimatePrincipals = ({ applyEstimates }: { applyEstimates: boolean }) =>
  estimateLinkPrincipals({
    rows: principalRows.value,
    balanceHistory: balanceHistoryQuery.data.value ?? [],
    balanceAnchorDate: props.loan.loanDetails.balanceAnchorDate,
    plannedPayment: props.loan.loanDetails.plannedPayment,
    fixedPrincipal: props.loan.loanDetails.fixedPrincipal,
    interestRate: props.loan.loanDetails.interestRate,
    decimals: loanDecimals.value,
    applyEstimates,
  });
const principalEstimates = computed(() => estimatePrincipals({ applyEstimates: false }));
const hasPrincipalEstimates = computed(() => Object.keys(principalEstimates.value).length > 0);
const applyAllEstimates = () => Object.assign(principals, estimatePrincipals({ applyEstimates: true }));

// Saved with the link: one month's interest on the balance that day, capped at what the principal leaves.
const interestEstimates = computed(() =>
  estimateLinkInterests({
    rows: principalRows.value.filter((row) => !isPrincipalInvalid(principalTxs.value.find((tx) => tx.id === row.id)!)),
    balanceHistory: balanceHistoryQuery.data.value ?? [],
    balanceAnchorDate: props.loan.loanDetails.balanceAnchorDate,
    fixedPrincipal: props.loan.loanDetails.fixedPrincipal,
    interestRate: props.loan.loanDetails.interestRate,
    decimals: loanDecimals.value,
  }),
);
const otherChargesOf = ({ tx }: { tx: TransactionModel }) =>
  roundToDecimals({
    value: tx.amount - (principals[tx.id] ?? 0) - (interestEstimates.value[tx.id] ?? 0),
    decimals: loanDecimals.value,
  });

const onPrincipalInput = ({ id, value }: { id: string; value: string | number | null }) => {
  principals[id] = typeof value === 'number' ? value : null;
};
const applyEstimate = ({ id }: { id: string }) => {
  principals[id] = principalEstimates.value[id] ?? null;
};

const formatLoanAmount = (amount: number) =>
  formatAmountByCurrencyCode({ amount, currencyCode: props.loan.currencyCode });

const isOverpayConfirmOpen = ref(false);
const overpayDetails = ref<LoanPaymentOverpayDetails | null>(null);

const {
  isResetButtonDisabled,
  isFiltersOutOfSync,
  resetFilters,
  applyFilters,
  appliedFilters,
  isAnyFiltersApplied,
  filters,
  transactionsPages,
  fetchNextPage: fetchNextTransactionPage,
  hasNextPage: hasNextTransactionsPage,
  isFetchingNextPage: isFetchingNextTransactionsPage,
  isFetched,
} = useTransactionsWithFilters({
  appendQueryKey: [computed(() => props.loan.id)],
  queryEnabled: computed(() => props.open),
  // No date bound: the start date is often the day the loan was entered, which would hide
  // every older payment.
  staticFilters: {
    transactionType: TRANSACTION_TYPES.expense,
    transferFilter: FILTER_OPERATION.exclude,
  },
});

const scrollAreaRef = ref<InstanceType<typeof ScrollArea> | null>(null);
const parentRef = computed<HTMLElement | null>(() => scrollAreaRef.value?.viewportRef?.viewportElement ?? null);
const flatTransactions = computed(() => transactionsPages.value?.pages?.flat() ?? []);
const hasLoadedSplitTransactions = computed(() => flatTransactions.value.some(hasSplits));
const isListEmpty = computed(() => isFetched.value && flatTransactions.value.length === 0);

const { format: formatDate } = useDateLocale();

// Payments dated before the balance anchor link as history only — the anchor
// snapshot already includes them, so they never reduce the outstanding balance.
// Warn upfront instead of letting the link silently "do nothing".
const preAnchorPickedCount = computed(() => {
  const anchorDate = props.loan.loanDetails.balanceAnchorDate;
  return flatTransactions.value.filter(
    (tx) =>
      pickedTransactionsIds.has(tx.id) &&
      isLoanPaymentPreAnchor({ paymentDate: tx.time, balanceAnchorDate: anchorDate }),
  ).length;
});

const anchorDateDisplay = computed(() => formatDate(parseISO(props.loan.loanDetails.balanceAnchorDate), 'MMM d, yyyy'));

const { virtualRows, totalSize, virtualizer } = useVirtualizedInfiniteScroll({
  items: flatTransactions,
  hasNextPage: hasNextTransactionsPage,
  fetchNextPage: fetchNextTransactionPage,
  isFetchingNextPage: isFetchingNextTransactionsPage,
  parentRef,
  enabled: computed(() => props.open),
  getItemKey: (index) => flatTransactions.value[index]!.id,
});

const renderedRows = computed(() =>
  virtualRows.value.map((virtualRow) => ({ virtualRow, tx: flatTransactions.value[virtualRow.index] })),
);

const measureRow = (el: Element | null) => {
  if (el) virtualizer.value.measureElement(el as HTMLElement);
};

const isFiltersDialogOpen = ref(false);
// A checked row hidden by a filter would need a principal the user can't see, so the selection resets.
watch(appliedFilters, () => {
  isFiltersDialogOpen.value = false;
  resetSelection();
});

const contentWrapperRef = ref<HTMLElement | null>(null);
const { width: contentWrapperWidth } = useElementSize(contentWrapperRef);
const isMobileView = computed(() => contentWrapperWidth.value <= CUSTOM_BREAKPOINTS.uiDesktop);

const performLink = async (confirmOverpay = false) => {
  const transactionIds = [...pickedTransactionsIds.values()];
  if (transactionIds.length === 0) return;
  const principalsPayload: Record<string, number> = {};
  const interestsPayload: Record<string, number> = {};
  for (const tx of principalTxs.value) {
    const principal = principals[tx.id];
    if (principal != null) principalsPayload[tx.id] = principal;
    const interest = interestEstimates.value[tx.id];
    if (interest != null) interestsPayload[tx.id] = interest;
  }

  try {
    const { linkedCount } = await linkMutation.mutateAsync({
      id: props.loan.id,
      transactionIds,
      principals: principalsPayload,
      interests: interestsPayload,
      confirmOverpay,
    });
    addNotification({
      text: t('loans.linkPayments.success', { count: linkedCount }, linkedCount),
      type: NotificationType.success,
    });
    isOverpayConfirmOpen.value = false;
    isOpen.value = false;
  } catch (error) {
    // The batch overshoots the owed balance. Surface the overshoot and let the
    // user confirm (FX rounding shouldn't hard-block linking real payments).
    if (isApiErrorWithCode(error, API_ERROR_CODES.loanPaymentOverpayConfirmationRequired)) {
      overpayDetails.value = (error.data.details as unknown as LoanPaymentOverpayDetails) ?? null;
      isOverpayConfirmOpen.value = true;
      return;
    }
    // A plain validation rejection (e.g. a stale selection) already carries a
    // localised message; show it. Anything else is unexpected → report it.
    if (isApiErrorWithCode(error, API_ERROR_CODES.validationError) && error.data?.message) {
      addNotification({ text: error.data.message, type: NotificationType.error });
    } else {
      addNotification({ text: t('loans.linkPayments.error'), type: NotificationType.error });
      captureException({ error, context: { source: 'loanLinkPayments' } });
    }
  }
};

const overpayAmountDisplay = computed(() =>
  overpayDetails.value
    ? formatAmountByCurrencyCode({ amount: overpayDetails.value.overpayBy, currencyCode: props.loan.currencyCode })
    : '',
);

watch(
  () => props.open,
  (open) => {
    if (!open) {
      resetSelection();
      for (const id of Object.keys(principals)) delete principals[id];
      isOverpayConfirmOpen.value = false;
      overpayDetails.value = null;
    }
  },
);
</script>

<template>
  <ResponsiveDialog v-model:open="isOpen" dialog-content-class="max-w-[900px] h-[85vh]" no-internal-scroll>
    <template #title>{{ $t('loans.linkPayments.title') }}</template>
    <template #description>{{ $t('loans.linkPayments.description') }}</template>

    <div
      ref="contentWrapperRef"
      class="grid min-h-0 flex-1 grid-cols-1 gap-4"
      :class="isMobileView ? 'grid-rows-[auto_minmax(0,1fr)]' : 'grid-cols-[max-content_minmax(0,1fr)]'"
    >
      <ScrollArea class="relative min-h-0 px-1">
        <template v-if="isMobileView">
          <RecordsFiltersDialog v-model:open="isFiltersDialogOpen" :is-any-filters-applied="isAnyFiltersApplied">
            <ScrollArea class="relative max-h-[calc(100vh-var(--header-height)-32px)]">
              <RecordsFilters
                v-model:filters="filters"
                :is-reset-button-disabled="isResetButtonDisabled"
                :is-filters-out-of-sync="isFiltersOutOfSync"
                @reset-filters="resetFilters"
                @apply-filters="applyFilters"
              />
            </ScrollArea>
          </RecordsFiltersDialog>
        </template>
        <template v-else>
          <RecordsFilters
            v-model:filters="filters"
            :is-reset-button-disabled="isResetButtonDisabled"
            :is-filters-out-of-sync="isFiltersOutOfSync"
            @reset-filters="resetFilters"
            @apply-filters="applyFilters"
          />
        </template>
      </ScrollArea>

      <div class="flex min-h-0 flex-col">
        <div class="mb-3 flex flex-wrap items-center gap-2 border-b pb-3">
          <span class="text-muted-foreground mr-auto text-sm">
            {{ $t('loans.linkPayments.selectedCount', { count: pickedTransactionsIds.size }) }}
          </span>
          <Button type="button" size="sm" variant="outline" :disabled="!isTransactionsPicked" @click="resetSelection">
            {{ $t('loans.linkPayments.clearSelection') }}
          </Button>
          <Button v-if="hasPrincipalEstimates" type="button" size="sm" variant="outline" @click="applyAllEstimates">
            {{ $t('loans.linkPayments.applyAllEstimates') }}
          </Button>
          <Button
            type="button"
            size="sm"
            :disabled="
              !isTransactionsPicked || missingPrincipalCount > 0 || hasInvalidPrincipal || linkMutation.isPending.value
            "
            :loading="linkMutation.isPending.value"
            @click="performLink()"
          >
            {{
              missingPrincipalCount > 0
                ? $t('loans.linkPayments.fillPrincipals', { count: missingPrincipalCount }, missingPrincipalCount)
                : $t('loans.linkPayments.linkSelected', { count: pickedTransactionsIds.size })
            }}
          </Button>
        </div>
        <Callout
          v-if="
            balanceHistoryQuery.isError.value &&
            (loan.loanDetails.plannedPayment != null || loan.loanDetails.fixedPrincipal != null)
          "
          variant="destructive"
          class="mb-3"
        >
          {{ $t('loans.linkPayments.estimatesUnavailable') }}
        </Callout>

        <Callout v-if="preAnchorPickedCount > 0" class="mb-3 text-xs">
          {{
            $t(
              'loans.linkPayments.preAnchorWarning',
              { count: preAnchorPickedCount, date: anchorDateDisplay },
              preAnchorPickedCount,
            )
          }}
          <Button type="button" variant="link" size="sm" class="h-auto p-0 text-xs" @click="emit('edit-loan')">
            {{ $t('loans.linkPayments.changeBalanceDate') }}
          </Button>
        </Callout>

        <Callout v-if="hasLoadedSplitTransactions" class="mb-3 text-xs">
          {{ $t('loans.linkPayments.splitNotLinkable') }}
        </Callout>

        <div v-if="isListEmpty" class="flex min-h-[40vh] flex-col items-center justify-center gap-2 text-center">
          <SearchXIcon class="text-muted-foreground size-8" />
          <p class="font-medium">{{ $t('loans.linkPayments.emptyTitle') }}</p>
          <p class="text-muted-foreground max-w-xs text-sm">{{ $t('loans.linkPayments.emptyDescription') }}</p>
        </div>

        <ScrollArea v-else-if="transactionsPages" ref="scrollAreaRef" class="min-h-0 flex-1" viewport-class="h-full">
          <div :style="{ height: `${totalSize}px`, position: 'relative' }">
            <div
              v-for="{ virtualRow, tx } in renderedRows"
              :key="String(virtualRow.key)"
              :ref="(el) => measureRow(el as Element | null)"
              :data-index="virtualRow.index"
              :style="{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start}px)`,
              }"
            >
              <template v-if="tx">
                <label
                  :class="[
                    'grid grid-cols-[min-content_minmax(0,1fr)] items-center gap-2 pr-3',
                    hasSplits(tx) ? 'cursor-not-allowed' : 'cursor-pointer',
                    { 'select-none': isShiftKeyPressed },
                  ]"
                >
                  <Checkbox
                    :model-value="pickedTransactionsIds.has(tx.id)"
                    :disabled="hasSplits(tx)"
                    @update:model-value="pickTransaction({ value: !!$event, index: virtualRow.index })"
                  />
                  <TransactionRecord :tx="tx" :class="{ 'pointer-events-none opacity-50': hasSplits(tx) }" />
                </label>
                <div v-if="takesPrincipal(tx)" class="pr-3 pb-3 pl-8">
                  <InputField
                    :model-value="principals[tx.id] ?? null"
                    type="number"
                    size="sm"
                    :decimals="loanDecimals"
                    only-positive
                    non-label-wrapper
                    :label="$t('loans.linkPayments.principalLabel')"
                    :placeholder="$t('loans.linkPayments.principalPlaceholder')"
                    :error-message="
                      isPrincipalInvalid(tx)
                        ? $t('loans.linkPayments.principalRangeError', {
                            amount: formatLoanAmount(tx.amount),
                          })
                        : undefined
                    "
                    trailing-icon-css-class="px-2"
                    @update:model-value="onPrincipalInput({ id: tx.id, value: $event })"
                  >
                    <template v-if="principalEstimates[tx.id] != null" #label-right>
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        class="text-muted-foreground h-auto p-0 text-xs font-normal"
                        @click="applyEstimate({ id: tx.id })"
                      >
                        {{
                          $t('loans.linkPayments.principalEstimate', {
                            amount: formatLoanAmount(principalEstimates[tx.id]!),
                          })
                        }}
                      </Button>
                    </template>
                    <template #iconTrailing>
                      <CurrencyChip :code="loan.currencyCode" />
                    </template>
                  </InputField>
                  <p v-if="interestEstimates[tx.id] != null" class="text-muted-foreground mt-1 text-xs">
                    {{
                      $t('loans.linkPayments.interestEstimateLine', {
                        interest: formatLoanAmount(interestEstimates[tx.id]!),
                        other: formatLoanAmount(otherChargesOf({ tx })),
                      })
                    }}
                  </p>
                </div>
              </template>
              <div v-else class="flex h-13 items-center justify-center">{{ $t('transactions.list.loadingMore') }}</div>
            </div>
          </div>
          <template v-if="!hasNextTransactionsPage">
            <p class="text-muted-foreground flex justify-center text-sm">{{ $t('transactions.list.noMoreData') }}</p>
          </template>
        </ScrollArea>
      </div>
    </div>
  </ResponsiveDialog>

  <ResponsiveAlertDialog
    v-model:open="isOverpayConfirmOpen"
    :confirm-label="$t('loans.linkPayments.overpayConfirmButton')"
    :confirm-disabled="linkMutation.isPending.value"
    confirm-variant="destructive"
    @confirm="performLink(true)"
  >
    <template #title>{{ $t('loans.linkPayments.overpayTitle') }}</template>
    <template #description>
      {{ $t('loans.linkPayments.overpayDescription', { amount: overpayAmountDisplay }) }}
    </template>
  </ResponsiveAlertDialog>
</template>
