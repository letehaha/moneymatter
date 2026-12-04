<script lang="ts" setup>
import { getVehicles } from '@/api/vehicles';
import { VUE_QUERY_CACHE_KEYS } from '@/common/const';
import { isValuation } from '@/common/utils/valuation-dates';
import { Button } from '@/components/lib/ui/button';
import { ROUTES_NAMES } from '@/routes';
import { useAccountsStore } from '@/stores';
import type { TransactionModel } from '@bt/shared/types';
import { useQuery } from '@tanstack/vue-query';
import { storeToRefs } from 'pinia';
import { DialogClose, DialogTitle } from 'reka-ui';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

const props = defineProps<{
  transaction: TransactionModel;
}>();

const emit = defineEmits<{ 'close-modal': [] }>();

const { accountsRecord } = storeToRefs(useAccountsStore());

const accountName = computed(() => accountsRecord.value[props.transaction.accountId]?.name ?? '');
const isValuationRow = computed(() => isValuation({ transaction: props.transaction }));
const copyKeys = computed(() =>
  isValuationRow.value
    ? {
        title: 'dialogs.manageTransaction.valuationLinked.title',
        description: 'dialogs.manageTransaction.valuationLinked.description',
        editHint: 'dialogs.manageTransaction.valuationLinked.editHint',
        cta: 'dialogs.manageTransaction.valuationLinked.openAccount',
      }
    : {
        title: 'dialogs.manageTransaction.vehicleLinked.title',
        description: 'dialogs.manageTransaction.vehicleLinked.description',
        editHint: 'dialogs.manageTransaction.vehicleLinked.editHint',
        cta: 'dialogs.manageTransaction.vehicleLinked.openVehicle',
      },
);

// The tx only carries accountId. Vehicles are a small list per user (typically
// 1–5); query and resolve client-side. Cached under the standard vehiclesList
// key, so this is a no-op when the user has already loaded /accounts.
const { data: vehicles } = useQuery({
  queryKey: VUE_QUERY_CACHE_KEYS.vehiclesList,
  queryFn: getVehicles,
  enabled: computed(() => !isValuationRow.value),
});

const vehicleId = computed(() => vehicles.value?.find((v) => v.accountId === props.transaction.accountId)?.id ?? null);

const ctaRoute = computed(() => {
  if (isValuationRow.value) return { name: ROUTES_NAMES.account, params: { id: props.transaction.accountId } };
  return vehicleId.value
    ? { name: ROUTES_NAMES.accountsVehicleDetails, params: { id: vehicleId.value } }
    : { name: ROUTES_NAMES.accounts };
});
</script>

<template>
  <div class="rounded-t-xl">
    <div class="bg-app-transfer-color h-3 rounded-t-lg" />
    <div class="mb-4 flex items-center justify-between px-6 py-3">
      <DialogTitle>
        <span class="text-2xl">
          {{ $t(copyKeys.title) }}
        </span>
      </DialogTitle>

      <DialogClose>
        <Button variant="ghost" @click="emit('close-modal')">
          {{ $t('dialogs.manageTransaction.form.closeButton') }}
        </Button>
      </DialogClose>
    </div>

    <div class="px-6 pb-6">
      <div class="bg-muted/30 border-border rounded-lg border p-4">
        <p class="text-sm">
          {{ $t(copyKeys.description, { name: accountName }) }}
        </p>
        <p class="text-muted-foreground mt-2 text-sm">
          {{ $t(copyKeys.editHint) }}
        </p>
      </div>

      <RouterLink :to="ctaRoute" class="block" @click="emit('close-modal')">
        <Button variant="outline" class="mt-4 w-full">
          {{ $t(copyKeys.cta, { name: accountName }) }}
        </Button>
      </RouterLink>
    </div>
  </div>
</template>
