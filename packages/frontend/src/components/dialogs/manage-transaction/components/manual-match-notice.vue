<template>
  <div class="bg-muted flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2">
    <p class="text-muted-foreground min-w-0 flex-1 basis-56 text-sm">
      {{ $t('dialogs.manageTransaction.manualMatch.description') }}
    </p>
    <template v-if="canUnmatch">
      <Button variant="outline" size="sm" :disabled="unmatch.isPending.value" @click="isConfirmOpen = true">
        <UnlinkIcon class="size-4" />
        {{ $t('dialogs.manageTransaction.manualMatch.unmatch') }}
      </Button>
      <ResponsiveAlertDialog
        v-model:open="isConfirmOpen"
        :confirm-label="$t('dialogs.manageTransaction.manualMatch.unmatch')"
        :confirm-disabled="unmatch.isPending.value"
        @confirm="unmatch.mutate({ id: transaction.id })"
      >
        <template #title>{{ $t('dialogs.manageTransaction.manualMatch.confirmTitle') }}</template>
        <template #description>{{ $t('dialogs.manageTransaction.manualMatch.confirmDescription') }}</template>
      </ResponsiveAlertDialog>
    </template>
  </div>
</template>

<script setup lang="ts">
import { unmatchTransaction } from '@/api/transactions';
import { VUE_QUERY_GLOBAL_PREFIXES } from '@/common/const';
import ResponsiveAlertDialog from '@/components/common/responsive-alert-dialog.vue';
import { Button } from '@/components/lib/ui/button';
import { useInvalidatingMutation } from '@/composable/data-queries/use-invalidating-mutation';
import { useAccountAccess } from '@/composable/use-account-access';
import { useAccountsStore } from '@/stores';
import type { TransactionModel } from '@bt/shared/types';
import { UnlinkIcon } from '@lucide/vue';
import { computed, ref, watchEffect } from 'vue';

const props = defineProps<{
  transaction: TransactionModel;
}>();
const emit = defineEmits<{ unmatched: [] }>();
const isPending = defineModel<boolean>('pending', { default: false });

const accountsStore = useAccountsStore();
const isConfirmOpen = ref(false);
const account = computed(() => accountsStore.accountsRecord[props.transaction.accountId]);
const { isOwner } = useAccountAccess(account);
// An account missing from the caller's list (a tracker share) is someone else's: the server allows only the owner.
const canUnmatch = computed(() => !!account.value && isOwner.value);

const unmatch = useInvalidatingMutation({
  mutationFn: unmatchTransaction,
  invalidateKeys: [[VUE_QUERY_GLOBAL_PREFIXES.transactionChange]],
  successKey: 'dialogs.manageTransaction.manualMatch.success',
  errorKey: 'dialogs.manageTransaction.manualMatch.error',
  onSuccess: () => {
    isConfirmOpen.value = false;
    emit('unmatched');
  },
});

watchEffect(() => {
  isPending.value = unmatch.isPending.value;
});
</script>
