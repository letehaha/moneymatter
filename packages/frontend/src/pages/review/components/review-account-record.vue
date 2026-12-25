<script setup lang="ts">
import AccountLogo from '@/components/common/account-logo.vue';
import { useAccountName } from '@/composable/use-account-name';
import { useAccountsStore } from '@/stores';
import type { TransactionModel } from '@bt/shared/types';
import { storeToRefs } from 'pinia';
import { computed } from 'vue';

import ReviewRecord from './review-record.vue';

const props = defineProps<{
  tx?: TransactionModel;
  isLarge?: boolean;
}>();

const getAccountName = useAccountName();
const { accountsRecord } = storeToRefs(useAccountsStore());
/** Undefined when the account belongs to someone else and isn't shared with the user. */
const account = computed(() => props.tx && accountsRecord.value[props.tx.accountId]);
</script>

<template>
  <ReviewRecord :title="getAccountName({ accountId: tx?.accountId })" :subtitle="tx?.note" :tx="tx" :is-large="isLarge">
    <template #icon>
      <AccountLogo v-if="account" :account="account" class="size-full rounded-full" />
      <span v-else class="bg-muted size-full rounded-full" />
    </template>
    <template #meta><slot name="meta" /></template>
  </ReviewRecord>
</template>
