<script setup lang="ts">
import { rebuildBalanceHistory } from '@/api/accounts';
import { VUE_QUERY_CACHE_KEYS, VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useNotificationCenter } from '@/components/notification-center';
import { extractApiErrorMessage, isHandledByApiClient } from '@/js/errors';
import { captureException } from '@/lib/sentry';
import { useAccountsStore } from '@/stores';
import { AccountModel } from '@bt/shared/types';
import { HistoryIcon } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{
  account: AccountModel;
}>();

const { t } = useI18n();
const { addSuccessNotification, addErrorNotification } = useNotificationCenter();
const accountsStore = useAccountsStore();
const queryClient = useQueryClient();
const isDialogOpen = ref(false);
const isRebuilding = ref(false);

const rebuild = async () => {
  isRebuilding.value = true;
  try {
    await rebuildBalanceHistory({ id: props.account.id });
  } catch (error) {
    if (isHandledByApiClient({ error })) return;
    const apiMessage = extractApiErrorMessage(error);
    if (!apiMessage)
      captureException({ error, context: { source: 'rebuildBalanceHistory', accountId: props.account.id } });
    addErrorNotification(apiMessage || t('pages.account.rebuildBalanceHistory.error'));
    return;
  } finally {
    isRebuilding.value = false;
  }

  isDialogOpen.value = false;
  addSuccessNotification(t('pages.account.rebuildBalanceHistory.success'));
  // No transaction changed, so the account's infinite transactions list would only refetch every loaded page.
  const [, accountTransactionsSegment] = VUE_QUERY_CACHE_KEYS.accountSpecificTransactions;
  queryClient.invalidateQueries({
    predicate: (query) => {
      const queryKey = query.queryKey as string[];
      return (
        queryKey.includes(VUE_QUERY_GLOBAL_PREFIXES.transactionChange) && !queryKey.includes(accountTransactionsSegment)
      );
    },
  });
  await accountsStore.loadAccounts();
};
</script>

<template>
  <div class="@container/rebuild-history">
    <div
      class="flex flex-col gap-3 @[400px]/rebuild-history:flex-row @[400px]/rebuild-history:items-center @[400px]/rebuild-history:gap-4"
    >
      <div class="min-w-0 flex-1">
        <p class="font-medium">{{ t('pages.account.rebuildBalanceHistory.title') }}</p>
        <p class="text-muted-foreground text-sm">{{ t('pages.account.rebuildBalanceHistory.description') }}</p>
      </div>

      <Button
        variant="outline"
        class="w-full @[400px]/rebuild-history:w-auto"
        :disabled="isRebuilding"
        :loading="isRebuilding"
        @click="isDialogOpen = true"
      >
        <HistoryIcon class="size-4" />
        {{ t('pages.account.rebuildBalanceHistory.title') }}
      </Button>
    </div>

    <ResponsiveAlertDialog
      v-model:open="isDialogOpen"
      :confirm-label="t('pages.account.rebuildBalanceHistory.title')"
      :confirm-disabled="isRebuilding"
      @confirm="rebuild"
    >
      <template #title>{{ t('pages.account.rebuildBalanceHistory.confirmTitle') }}</template>
      <template #description>{{ t('pages.account.rebuildBalanceHistory.confirmText') }}</template>
    </ResponsiveAlertDialog>
  </div>
</template>
