<template>
  <div class="flex min-h-0 flex-1 animate-pulse flex-col overflow-hidden" aria-hidden="true">
    <div class="grid @xl:grid-cols-2 @xl:gap-x-6">
      <div v-for="row in ROWS" :key="row" class="grid gap-2 py-2">
        <div class="flex items-center justify-between gap-3">
          <div class="bg-muted h-4 w-32 rounded" />
          <div class="bg-muted h-4 w-10 rounded" />
        </div>
        <div class="bg-muted h-1.5 rounded-full" />
        <div class="flex items-center justify-between gap-3">
          <div class="bg-muted h-3 w-24 rounded" />
          <div class="bg-muted h-3 w-16 rounded" />
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
const ROWS = 3;
</script>
