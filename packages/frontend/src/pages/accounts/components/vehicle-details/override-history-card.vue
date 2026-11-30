<script setup lang="ts">
import { deleteTransaction, loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useFormatCurrency } from '@/composable';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { maskAmountText } from '@/js/helpers/formatters';
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import { captureException } from '@/lib/sentry';
import {
  FILTER_OPERATION,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { ArrowDownRightIcon, ArrowUpRightIcon, HistoryIcon, ScaleIcon, Trash2Icon } from '@lucide/vue';
import { format } from 'date-fns';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const OVERRIDE_HISTORY_LIMIT = 100;

const props = defineProps<{
  accountId: string;
  currencyCode: string;
  readonly?: boolean;
  /** Lists the valuations of a value-tracked account: the value each one set, not the change. */
  valueTracked?: boolean;
}>();

const { t } = useI18n();
const queryClient = useQueryClient();
const { addNotification } = useNotificationCenter();
const { formatAmountByCurrencyCode } = useFormatCurrency();

const queryKey = computed(() => [...VUE_QUERY_CACHE_KEYS.vehicleOverrideHistory, props.accountId]);

const {
  data,
  isLoading: isOverridesLoading,
  isError: isOverridesError,
  refetch: refetchOverrides,
} = useQuery({
  queryKey,
  queryFn: () =>
    loadTransactions({
      accountIds: [props.accountId],
      transferFilter: FILTER_OPERATION.only,
      limit: OVERRIDE_HISTORY_LIMIT,
      offset: 0,
    }),
  enabled: computed(() => !props.valueTracked),
});

const {
  valuations,
  isLoading: isValuationsLoading,
  isError: isValuationsError,
  refetch: refetchValuations,
} = useAccountValuations({
  accountId: () => props.accountId,
  enabled: () => !!props.valueTracked,
});

const isLoading = computed(() => (props.valueTracked ? isValuationsLoading.value : isOverridesLoading.value));
const isError = computed(() => (props.valueTracked ? isValuationsError.value : isOverridesError.value));
const retry = () => (props.valueTracked ? refetchValuations() : refetchOverrides());

const overrides = computed(() =>
  props.valueTracked
    ? [...valuations.value].reverse()
    : (data.value ?? []).filter((tx) => tx.transferNature === TRANSACTION_TRANSFER_NATURE.transfer_out_wallet),
);

const copyKeys = computed(() =>
  props.valueTracked
    ? {
        title: 'pages.account.valuationHistory.title',
        empty: 'pages.account.valuationHistory.empty',
        loadError: 'pages.account.valuationHistory.loadError',
        delete: 'pages.account.valuationHistory.delete',
        deleteTitle: 'pages.account.valuationHistory.deleteTitle',
        deleteDescription: 'pages.account.valuationHistory.deleteDescription',
        deleteConfirm: 'pages.account.valuationHistory.deleteConfirm',
        deleteSuccess: 'pages.account.valuationHistory.deleteSuccess',
        deleteError: 'pages.account.valuationHistory.deleteError',
      }
    : {
        title: 'pages.vehicleDetails.overrideHistory.title',
        empty: 'pages.vehicleDetails.overrideHistory.empty',
        loadError: 'pages.vehicleDetails.overrideHistory.loadError',
        delete: 'pages.vehicleDetails.overrideHistory.delete',
        deleteTitle: 'pages.vehicleDetails.overrideHistory.deleteTitle',
        deleteDescription: 'pages.vehicleDetails.overrideHistory.deleteDescription',
        deleteConfirm: 'pages.vehicleDetails.overrideHistory.deleteConfirm',
        deleteSuccess: 'pages.vehicleDetails.overrideHistory.deleteSuccess',
        deleteError: 'pages.vehicleDetails.overrideHistory.deleteError',
      },
);

const formatRowAmount = ({ tx }: { tx: TransactionModel }) => {
  if (props.valueTracked)
    return formatAmountByCurrencyCode({ amount: tx.valueSetTo!, currencyCode: props.currencyCode });
  const sign = tx.transactionType === TRANSACTION_TYPES.income ? '+' : '−';
  return `${sign} ${formatAmountByCurrencyCode({ amount: tx.amount, currencyCode: props.currencyCode })}`;
};

const rowColorClass = ({ tx }: { tx: TransactionModel }) => {
  if (props.valueTracked) return 'text-foreground';
  return tx.transactionType === TRANSACTION_TYPES.income ? 'text-app-income-color' : 'text-app-expense-color';
};

const rowIcon = ({ tx }: { tx: TransactionModel }) => {
  if (props.valueTracked) return ScaleIcon;
  return tx.transactionType === TRANSACTION_TYPES.income ? ArrowUpRightIcon : ArrowDownRightIcon;
};

const txToDelete = ref<string | null>(null);

const deleteMutation = useMutation({
  mutationFn: (id: string) => deleteTransaction(id),
});

const confirmDelete = async () => {
  if (!txToDelete.value) return;
  const id = txToDelete.value;
  txToDelete.value = null;

  try {
    await deleteMutation.mutateAsync(id);
    addNotification({
      text: t(copyKeys.value.deleteSuccess),
      type: NotificationType.success,
    });
    // Every transaction-derived key carries the transactionChange prefix, so one predicate invalidation refreshes them all.
    queryClient.invalidateQueries({
      predicate: (q) => (q.queryKey as string[]).includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange),
    });
  } catch (error) {
    addNotification({
      text: t(copyKeys.value.deleteError),
      type: NotificationType.error,
    });
    captureException({
      error,
      context: {
        source: props.valueTracked ? 'valuationHistoryDelete' : 'vehicleOverrideHistoryDelete',
        transactionId: id,
      },
    });
  }
};
</script>

<template>
  <div class="bg-card rounded-2xl border p-5 shadow-xs">
    <div class="mb-4 flex items-center gap-2">
      <HistoryIcon class="text-muted-foreground size-4" />
      <h3 class="text-sm font-semibold tracking-tight">{{ $t(copyKeys.title) }}</h3>
    </div>

    <div v-if="isLoading" class="bg-muted/30 h-16 animate-pulse rounded-lg"></div>

    <div
      v-else-if="isError"
      class="text-muted-foreground flex items-center justify-between gap-3 py-2 text-sm"
      role="alert"
    >
      {{ $t(copyKeys.loadError) }}
      <UiButton variant="outline" size="sm" @click="retry">{{ $t('common.actions.retry') }}</UiButton>
    </div>

    <p v-else-if="overrides.length === 0" class="text-muted-foreground py-2 text-sm">
      {{ $t(copyKeys.empty) }}
    </p>

    <ul v-else class="divide-border grid divide-y">
      <li
        v-for="tx in overrides"
        :key="tx.id"
        class="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
      >
        <div class="flex min-w-0 items-center gap-3">
          <span
            class="bg-muted/40 flex size-8 shrink-0 items-center justify-center rounded-full"
            :class="rowColorClass({ tx })"
          >
            <component :is="rowIcon({ tx })" class="size-4" />
          </span>
          <div class="min-w-0">
            <div class="text-foreground text-sm font-medium tabular-nums">
              <span :class="rowColorClass({ tx })">
                {{ maskAmountText({ text: formatRowAmount({ tx }) }) }}
              </span>
            </div>
            <div class="text-muted-foreground truncate text-xs">
              {{ format(getTransactionRowDate({ transaction: tx }), 'MMM d, yyyy') }}
              <span v-if="tx.note">· {{ tx.note }}</span>
            </div>
          </div>
        </div>

        <DesktopOnlyTooltip v-if="!readonly" :content="$t(copyKeys.delete)">
          <UiButton
            variant="ghost-destructive"
            size="icon-sm"
            :disabled="deleteMutation.isPending.value"
            @click="txToDelete = tx.id"
          >
            <Trash2Icon class="size-4" />
          </UiButton>
        </DesktopOnlyTooltip>
      </li>
    </ul>

    <ResponsiveAlertDialog
      :open="txToDelete !== null"
      :confirm-label="$t(copyKeys.deleteConfirm)"
      confirm-variant="destructive"
      @update:open="(val) => (val ? null : (txToDelete = null))"
      @confirm="confirmDelete"
    >
      <template #title>{{ $t(copyKeys.deleteTitle) }}</template>
      <template #description>{{ $t(copyKeys.deleteDescription) }}</template>
    </ResponsiveAlertDialog>
  </div>
</template>
