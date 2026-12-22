<template>
  <div class="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden" aria-hidden="true">
    <TransactionRecordSkeleton v-for="i in ROWS" :key="i" />
  </div>
</template>

<script lang="ts" setup>
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';

const ROWS = 8;
</script>
