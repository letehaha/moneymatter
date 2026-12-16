<script lang="ts" setup>
import VentureDealLogo from '@/components/common/venture-deal-logo.vue';
import { Button } from '@/components/lib/ui/button';
import { useTransactionVentureLink } from '@/composable/data-queries/venture/events';
import { ROUTES_NAMES } from '@/routes';
import type { TransactionModel } from '@bt/shared/types';
import { DialogClose, DialogTitle } from 'reka-ui';
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import ManualMatchNotice from './manual-match-notice.vue';

const props = defineProps<{
  transaction: TransactionModel;
}>();

const emit = defineEmits<{
  'close-modal': [];
}>();

const { data: ventureLink } = useTransactionVentureLink(() => props.transaction);

// A soft-deleted deal has no detail page, so it falls back to the overview.
const ventureRoute = computed(() =>
  ventureLink.value && !ventureLink.value.isDealDeleted
    ? { name: ROUTES_NAMES.ventureDealDetail, params: { dealId: ventureLink.value.dealId } }
    : { name: ROUTES_NAMES.venture },
);
</script>

<template>
  <div class="rounded-t-xl">
    <div class="bg-app-transfer-color h-3 rounded-t-lg" />
    <div class="mb-4 flex items-center justify-between px-6 py-3">
      <DialogTitle>
        <span class="text-2xl">
          {{ $t('dialogs.manageTransaction.ventureLinked.title') }}
        </span>
      </DialogTitle>

      <DialogClose>
        <Button variant="ghost" @click="emit('close-modal')">
          {{ $t('dialogs.manageTransaction.form.closeButton') }}
        </Button>
      </DialogClose>
    </div>

    <div class="px-6 pb-6">
      <ManualMatchNotice
        v-if="transaction.manualMatch"
        class="mb-4"
        :transaction="transaction"
        @unmatched="emit('close-modal')"
      />
      <div class="bg-muted/30 border-border rounded-lg border p-4">
        <p v-if="ventureLink" class="mb-2 flex items-center gap-1.5 font-medium">
          <VentureDealLogo :deal="{ ...ventureLink, name: ventureLink.dealName }" class="size-5" />
          <span class="truncate">{{ ventureLink.dealName }}</span>
        </p>
        <p class="text-sm">
          {{ $t('dialogs.manageTransaction.ventureLinked.description') }}
        </p>
        <p class="text-muted-foreground mt-2 text-sm">
          {{ $t('dialogs.manageTransaction.ventureLinked.editHint') }}
        </p>
      </div>

      <Button as-child variant="outline" class="mt-4 w-full">
        <RouterLink :to="ventureRoute" @click="emit('close-modal')">
          {{ $t('dialogs.manageTransaction.ventureLinked.openVenture') }}
        </RouterLink>
      </Button>
    </div>
  </div>
</template>
