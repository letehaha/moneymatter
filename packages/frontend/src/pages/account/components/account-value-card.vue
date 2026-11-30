<script setup lang="ts">
import CurrencyAmount from '@/components/common/currency-amount.vue';
import { Button } from '@/components/lib/ui/button';
import { useAccountAccess } from '@/composable/use-account-access';
import { ACCOUNT_TYPES, type AccountModel } from '@bt/shared/types';
import { ScaleIcon } from '@lucide/vue';
import { computed, ref, toRef } from 'vue';

import BalanceAdjustmentDialog from './balance-adjustment-dialog.vue';

const props = defineProps<{ account: AccountModel }>();

const { isOwner } = useAccountAccess(toRef(() => props.account));
const canSetValue = computed(() => isOwner.value && props.account.type === ACCOUNT_TYPES.system);
const isDialogOpen = ref(false);
</script>

<template>
  <div class="bg-card flex items-center justify-between gap-4 rounded-2xl border p-5 shadow-xs">
    <div class="min-w-0">
      <div class="text-muted-foreground text-sm">{{ $t('pages.account.valueCard.title') }}</div>
      <div class="text-amount text-2xl">
        <CurrencyAmount bare responsive :amount="account.currentBalance" :owner="account" />
        {{ account.currencyCode }}
      </div>
    </div>

    <Button v-if="canSetValue" variant="outline" @click="isDialogOpen = true">
      <ScaleIcon class="size-4" />
      {{ $t('pages.account.valueCard.setValue') }}
    </Button>

    <BalanceAdjustmentDialog v-if="isDialogOpen" :account="account" @close="isDialogOpen = false" />
  </div>
</template>
