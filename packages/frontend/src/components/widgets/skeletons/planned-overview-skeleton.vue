<template>
  <div class="flex min-h-0 flex-1 flex-col overflow-hidden" aria-hidden="true">
    <div class="pb-2.5">
      <div class="bg-muted h-7 w-36 max-w-full animate-pulse rounded" />
      <div class="mt-1.5 flex justify-between gap-2">
        <div class="bg-muted/60 h-3 w-32 animate-pulse rounded" />
        <div class="bg-muted/60 h-3 w-16 animate-pulse rounded" />
      </div>
    </div>

    <div class="border-border/60 border-t pt-2 pb-1">
      <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
    </div>

    <div class="-mx-2 flex flex-col gap-0.5">
      <TransactionRecordSkeleton v-for="i in 5" :key="i" compact />
    </div>
  </div>
</template>

<script lang="ts" setup>
import TransactionRecordSkeleton from '@/components/transactions-list/transaction-record-skeleton.vue';
</script>
