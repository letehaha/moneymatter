<script setup lang="ts">
import { deleteTransaction, loadTransactions } from '@/api/transactions';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import UiButton from '@/components/lib/ui/button/Button.vue';
import { DesktopOnlyTooltip } from '@/components/lib/ui/tooltip';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { useFormatCurrency } from '@/composable';
import { useAccountValuations } from '@/composable/data-queries/account-valuations';
import { useDateLocale } from '@/composable/use-date-locale';
import { maskAmountText } from '@/js/helpers/formatters';
import { getTransactionRowDate } from '@/common/utils/valuation-dates';
import { formatShare } from '@/common/utils/percentage';
import { captureException } from '@/lib/sentry';
import { type AssetPurchase, getLeadingPurchase } from '@/pages/account/asset-purchase';
import { type ValuationChange, valuationChanges } from '@/pages/account/valuation-changes';
import {
  FILTER_OPERATION,
  TRANSACTION_TRANSFER_NATURE,
  TRANSACTION_TYPES,
  type TransactionModel,
} from '@bt/shared/types';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { ArrowDownRightIcon, ArrowUpRightIcon, HistoryIcon, PencilIcon, TagIcon, Trash2Icon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const OVERRIDE_HISTORY_LIMIT = 100;

const props = defineProps<{
  accountId: string;
  currencyCode: string;
  readonly?: boolean;
  /** Lists the valuations of a value-tracked account: the value each one set, with its change from the one before. */
  valueTracked?: boolean;
  /** No card frame or title, for a parent that frames it (e.g. a tab). */
  bare?: boolean;
  /** The asset's purchase; it closes the value-tracked list when dated before the first valuation. */
  purchase?: AssetPurchase | null;
}>();
const emit = defineEmits<{ 'edit-purchase': [] }>();

const ENTRY_GRID_CLASS =
  'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-start tabular-nums @md/history:grid-cols-[minmax(0,1fr)_auto_auto]';
const CHANGE_SLOT_CLASS =
  'col-start-1 row-start-2 text-sm @md/history:col-start-2 @md/history:row-start-1 @md/history:pl-3 @md/history:leading-6';
const ORIGIN_NODE_CLASS =
  'bg-primary/15 text-primary-text flex size-6 shrink-0 items-center justify-center rounded-full';
const ACTION_CLASS = 'text-muted-foreground col-start-2 row-start-1 -my-1 -mr-2 ml-1 @md/history:col-start-3';

const { t } = useI18n();
const queryClient = useQueryClient();
const { addNotification } = useNotificationCenter();
const { formatAmountByCurrencyCode } = useFormatCurrency();
const { format } = useDateLocale();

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

const formatAmount = ({ amount }: { amount: number }) =>
  maskAmountText({ text: formatAmountByCurrencyCode({ amount, currencyCode: props.currencyCode }) });

const formatRowAmount = ({ tx }: { tx: TransactionModel }) => {
  const sign = tx.transactionType === TRANSACTION_TYPES.income ? '+' : '−';
  return `${sign} ${formatAmountByCurrencyCode({ amount: tx.amount, currencyCode: props.currencyCode })}`;
};

const rowColorClass = ({ tx }: { tx: TransactionModel }) =>
  tx.transactionType === TRANSACTION_TYPES.income ? 'text-app-income-color' : 'text-app-expense-color';

const rowIcon = ({ tx }: { tx: TransactionModel }) =>
  tx.transactionType === TRANSACTION_TYPES.income ? ArrowUpRightIcon : ArrowDownRightIcon;

const leadingPurchase = computed(() => {
  const first = valuations.value[0];
  return first
    ? getLeadingPurchase({
        purchase: props.purchase,
        firstValuationDate: getTransactionRowDate({ transaction: first }),
      })
    : null;
});
const hasOlderEntry = ({ index }: { index: number }) => index < overrides.value.length - 1 || !!leadingPurchase.value;
const changes = computed(() =>
  valuationChanges({ valuations: valuations.value, baseline: leadingPurchase.value?.price }),
);
const sign = ({ value }: { value: number }) => (value < 0 ? '−' : '+');
const changeLabel = ({ change }: { change: ValuationChange }) =>
  [
    `${sign({ value: change.amount })}${formatAmount({ amount: Math.abs(change.amount) })}`,
    ...(change.fraction === null
      ? []
      : [`${sign({ value: change.fraction })}${formatShare({ fraction: Math.abs(change.fraction) })}`]),
  ].join(' · ');
const changeToneClass = ({ amount }: { amount: number }) => {
  if (amount > 0) return 'text-success-text';
  if (amount < 0) return 'text-destructive-text';
  return 'text-muted-foreground';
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
  <div :class="['@container/history', !bare && 'bg-card rounded-2xl border p-5 shadow-xs']">
    <div v-if="!bare" class="mb-4 flex items-center gap-2">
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

    <ul v-else-if="valueTracked">
      <li v-for="(tx, index) in overrides" :key="tx.id" class="flex gap-3">
        <div class="flex w-6 shrink-0 flex-col items-center" aria-hidden="true">
          <span v-if="!hasOlderEntry({ index })" :class="ORIGIN_NODE_CLASS"><TagIcon class="size-3" /></span>
          <span
            v-else
            :class="[
              'mt-1.5 size-3 shrink-0 rounded-full',
              index === 0 ? 'bg-primary ring-primary/20 ring-4' : 'border-muted-foreground/60 border-2',
            ]"
          />
          <span v-if="hasOlderEntry({ index })" class="bg-border mt-1.5 w-0.5 flex-1" />
        </div>
        <div :class="[ENTRY_GRID_CLASS, hasOlderEntry({ index }) && 'pb-5']">
          <span class="font-semibold">{{ formatAmount({ amount: tx.valueSetTo! }) }}</span>
          <span
            v-if="changes.get(tx.id)"
            :class="[CHANGE_SLOT_CLASS, 'font-medium', changeToneClass({ amount: changes.get(tx.id)!.amount })]"
          >
            {{ changeLabel({ change: changes.get(tx.id)! }) }}
          </span>
          <DesktopOnlyTooltip v-if="!readonly" :content="$t(copyKeys.delete)">
            <UiButton
              variant="ghost"
              size="icon-sm"
              :class="[ACTION_CLASS, 'hover:text-destructive-text']"
              :aria-label="$t(copyKeys.delete)"
              :disabled="deleteMutation.isPending.value"
              @click="txToDelete = tx.id"
            >
              <Trash2Icon class="size-4" />
            </UiButton>
          </DesktopOnlyTooltip>
          <span class="text-muted-foreground col-start-1 row-start-3 text-sm break-words @md/history:row-start-2">
            {{ format(getTransactionRowDate({ transaction: tx }), 'MMM d, yyyy') }}
            <template v-if="!changes.get(tx.id)">· {{ $t('pages.account.valuationHistory.firstValue') }}</template>
            <template v-if="tx.note">· {{ tx.note }}</template>
          </span>
        </div>
      </li>
      <li v-if="leadingPurchase" class="flex gap-3">
        <span :class="ORIGIN_NODE_CLASS" aria-hidden="true"><TagIcon class="size-3" /></span>
        <div :class="ENTRY_GRID_CLASS">
          <span class="font-semibold">{{ formatAmount({ amount: leadingPurchase.price }) }}</span>
          <DesktopOnlyTooltip v-if="!readonly" :content="$t('pages.account.asset.menu.editPurchase')">
            <UiButton
              variant="ghost"
              size="icon-sm"
              :class="ACTION_CLASS"
              :aria-label="$t('pages.account.asset.menu.editPurchase')"
              @click="emit('edit-purchase')"
            >
              <PencilIcon class="size-4" />
            </UiButton>
          </DesktopOnlyTooltip>
          <span class="text-muted-foreground col-start-1 row-start-3 text-sm @md/history:row-start-2">
            {{ format(leadingPurchase.date, 'MMM d, yyyy') }} · {{ $t('pages.account.asset.purchase.price') }}
          </span>
        </div>
      </li>
    </ul>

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
