<template>
  <div class="flex min-h-0 flex-1 animate-pulse flex-col overflow-hidden" aria-hidden="true">
    <div class="flex items-center gap-5 pb-3">
      <div class="border-muted size-28 shrink-0 rounded-full border-[9px]" />
      <div class="grid gap-2">
        <div class="bg-muted h-8 w-28 rounded" />
        <div class="bg-muted h-4 w-24 rounded" />
        <div class="bg-muted h-3 w-20 rounded" />
      </div>
    </div>
    <div v-for="row in ROWS" :key="row" class="grid gap-2 py-2">
      <div class="flex items-center justify-between gap-3">
        <div class="bg-muted h-4 w-24 rounded" />
        <div class="bg-muted h-5 w-14 rounded-full" />
      </div>
      <div class="bg-muted h-1.5 rounded-full" />
      <div class="bg-muted h-3 w-32 rounded" />
    </div>
  </div>
</template>

<script lang="ts" setup>
const ROWS = 3;
</script>
