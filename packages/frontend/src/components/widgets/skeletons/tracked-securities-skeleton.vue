<template>
  <div class="flex min-h-0 flex-1 animate-pulse flex-col overflow-hidden" aria-hidden="true">
    <div v-for="row in ROWS" :key="row" class="flex items-center gap-3 py-2">
      <div class="bg-muted size-7 shrink-0 rounded-full" />
      <div class="grid flex-1 gap-1.5">
        <div class="bg-muted h-4 w-14 rounded" />
        <div class="bg-muted h-3 w-32 rounded" />
      </div>
      <div class="grid justify-items-end gap-1.5">
        <div class="bg-muted h-4 w-16 rounded" />
        <div class="bg-muted h-3 w-10 rounded" />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
const ROWS = 5;
</script>
