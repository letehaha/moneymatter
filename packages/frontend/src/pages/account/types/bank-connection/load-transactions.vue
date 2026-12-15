<script lang="ts" setup>
import { loadTransactionsForPeriod as apiLoadTransactions } from '@/api/bank-data-providers';
import { loadTransactions } from '@/api/transactions';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { DateSelector } from '@/components/lib/ui/date-selector';
import * as Tooltip from '@/components/lib/ui/tooltip';
import { NotificationType, useNotificationCenter } from '@/components/notification-center';
import { type Period } from '@/composable/use-period-navigation';
import { useSyncStatus } from '@/composable/use-sync-status';
import {
  ACCOUNT_TYPES,
  AccountModel,
  MONOBANK_HISTORY_END_EMPTY_REQUESTS,
  MONOBANK_HISTORY_START,
  MONOBANK_MAX_DAYS_PER_REQUEST,
  SORT_DIRECTIONS,
} from '@bt/shared/types';
import { addYears, differenceInDays, max, startOfDay, subDays } from 'date-fns';
import { useMutation } from '@tanstack/vue-query';
import { CalendarIcon } from '@lucide/vue';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const { t } = useI18n();

const props = defineProps<{
  account: AccountModel;
}>();

const { addNotification } = useNotificationCenter();
const { accountStatuses, watchSync } = useSyncStatus();

// Check if there's an active sync for this specific account
const isAccountSyncing = computed(() => {
  const status = accountStatuses.value.find((s) => s.accountId === props.account.id);
  return status?.status === 'syncing' || status?.status === 'queued';
});

// Mirrors the backend providers that implement `loadTransactionsForPeriod`.
const PROVIDERS_WITH_PERIOD_SYNC: ACCOUNT_TYPES[] = [ACCOUNT_TYPES.monobank, ACCOUNT_TYPES.simplefin];
const isPeriodSyncSupported = computed(() => PROVIDERS_WITH_PERIOD_SYNC.includes(props.account.type));
// Monobank loads through a background queue, so it has no 1-year cap.
const isMonobank = computed(() => props.account.type === ACCOUNT_TYPES.monobank);

const pendingLoad = ref<{ period: Period; allHistory: boolean } | null>(null);
const isLongPeriodConfirmOpen = computed({
  get: () => pendingLoad.value !== null,
  set: (open: boolean) => {
    if (!open) pendingLoad.value = null;
  },
});
const pendingMinutes = computed(() => {
  if (!pendingLoad.value) return 0;
  const { from, to } = pendingLoad.value.period;
  // One request per minute, each covering MONOBANK_MAX_DAYS_PER_REQUEST days.
  return Math.ceil(differenceInDays(to, from) / MONOBANK_MAX_DAYS_PER_REQUEST);
});

const yesterday = startOfDay(subDays(new Date(), 1));

const dateRange = ref<Period>({
  from: yesterday,
  to: yesterday,
});
const isLoading = ref(false);

const handlePeriodUpdate = (period: Period) => {
  if (period.to <= addYears(period.from, 1)) return loadPeriod({ period });

  if (isMonobank.value) {
    pendingLoad.value = { period, allHistory: false };
    return;
  }

  addNotification({
    text: t('pages.account.loadTransactions.dateRangeExceeds'),
    type: NotificationType.error,
  });
};

// Starts at the oldest transaction already loaded and goes back; the backend stops once history ends.
const { mutate: loadAllAvailable, isPending: isLookingUpOldest } = useMutation({
  mutationFn: () =>
    loadTransactions({ accountIds: [props.account.id], order: SORT_DIRECTIONS.asc, limit: 1, isPlanned: false }),
  onSuccess: ([oldest]) => {
    const from = new Date(MONOBANK_HISTORY_START);
    pendingLoad.value = {
      period: { from, to: oldest ? max([new Date(oldest.time), from]) : new Date() },
      allHistory: true,
    };
  },
  onError: (error) => {
    const e = error as { data?: { message?: string } };
    addNotification({
      text: e?.data?.message || t('pages.account.loadTransactions.failed'),
      type: NotificationType.error,
    });
  },
});

const confirmLongPeriod = () => {
  if (pendingLoad.value) loadPeriod(pendingLoad.value);
  pendingLoad.value = null;
};

const loadPeriod = async ({ period, allHistory = false }: { period: Period; allHistory?: boolean }) => {
  dateRange.value = period;

  if (!props.account.bankDataProviderConnectionId) {
    addNotification({
      text: t('pages.account.loadTransactions.notLinked'),
      type: NotificationType.error,
    });
    return;
  }

  try {
    const { from, to } = period;

    isLoading.value = true;

    await watchSync();

    const result = await apiLoadTransactions({
      connectionId: props.account.bankDataProviderConnectionId,
      accountId: props.account.id,
      from: from.toISOString(),
      to: to.toISOString(),
      allHistory,
    });

    // Inline providers (jobGroupId === null) have already finished: success only if
    // the window had data. Queue-based providers (e.g. Monobank) report async progress.
    const isInlineWithData = result.jobGroupId === null && Boolean(result.createdCount || result.fetchedCount);
    addNotification({
      text: result.message,
      type: isInlineWithData ? NotificationType.success : NotificationType.info,
    });

    // SSE will provide updates as sync progresses (queue-based providers)
  } catch (error) {
    const e = error as { data?: { message?: string } };
    addNotification({
      text: e?.data?.message || t('pages.account.loadTransactions.failed'),
      type: NotificationType.error,
      visibilityTime: 10_000, // 10 seconds for error messages to give user time to read
    });
  } finally {
    isLoading.value = false;
  }
};
</script>

<template>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <p>{{ t('pages.account.loadTransactions.title') }}</p>

    <Tooltip.TooltipProvider v-if="!isPeriodSyncSupported">
      <Tooltip.Tooltip :delay-duration="0">
        <Tooltip.TooltipTrigger as-child>
          <span class="inline-block">
            <Button disabled class="pointer-events-none min-w-25" size="sm">
              <CalendarIcon class="size-4" />
              {{ t('pages.account.loadTransactions.selectPeriod') }}
            </Button>
          </span>
        </Tooltip.TooltipTrigger>
        <Tooltip.TooltipContent>
          {{ t('pages.account.loadTransactions.notSupportedByProvider') }}
        </Tooltip.TooltipContent>
      </Tooltip.Tooltip>
    </Tooltip.TooltipProvider>

    <div v-else class="flex flex-wrap items-center justify-end gap-2">
      <Button
        v-if="isMonobank"
        :disabled="isLoading || isAccountSyncing || isLookingUpOldest"
        variant="outline"
        size="sm"
        @click="loadAllAvailable()"
      >
        {{
          isLookingUpOldest
            ? t('pages.account.loadTransactions.loading')
            : t('pages.account.loadTransactions.allAvailable')
        }}
      </Button>

      <DateSelector
        :model-value="dateRange"
        :allowed-filter-modes="['between']"
        @update:model-value="handlePeriodUpdate"
      >
        <template #trigger="{ triggerText }">
          <Button :disabled="isLoading || isAccountSyncing" class="min-w-25" size="sm">
            <CalendarIcon class="size-4" />
            {{ isLoading || isAccountSyncing ? t('pages.account.loadTransactions.loading') : triggerText }}
          </Button>
        </template>
      </DateSelector>
    </div>

    <ResponsiveAlertDialog
      v-model:open="isLongPeriodConfirmOpen"
      :confirm-label="t('pages.account.loadTransactions.longPeriodConfirm.confirm')"
      @confirm="confirmLongPeriod"
    >
      <template #title>
        {{
          pendingLoad?.allHistory
            ? t('pages.account.loadTransactions.longPeriodConfirm.allHistoryTitle')
            : t('pages.account.loadTransactions.longPeriodConfirm.title')
        }}
      </template>
      <template #description>
        <p class="text-foreground mb-3 text-base font-medium">
          {{
            pendingLoad?.allHistory
              ? t('pages.account.loadTransactions.longPeriodConfirm.estimateUpTo', { minutes: pendingMinutes })
              : t('pages.account.loadTransactions.longPeriodConfirm.estimateAbout', { minutes: pendingMinutes })
          }}
        </p>
        <ul class="list-disc space-y-1 pl-5 text-sm">
          <li>{{ t('pages.account.loadTransactions.longPeriodConfirm.points.rateLimit') }}</li>
          <template v-if="pendingLoad?.allHistory">
            <li>{{ t('pages.account.loadTransactions.longPeriodConfirm.points.backwards') }}</li>
            <li>
              {{
                t('pages.account.loadTransactions.longPeriodConfirm.points.stops', {
                  emptyMonths: MONOBANK_HISTORY_END_EMPTY_REQUESTS,
                })
              }}
            </li>
          </template>
          <li>{{ t('pages.account.loadTransactions.longPeriodConfirm.points.background') }}</li>
        </ul>
      </template>
    </ResponsiveAlertDialog>
  </div>
</template>
