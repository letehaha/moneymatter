<template>
  <div class="-mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden" aria-hidden="true">
    <div v-for="n in ROWS" :key="n" class="flex h-9 shrink-0 items-center gap-2 rounded-md px-3">
      <div class="bg-muted size-5 animate-pulse rounded-full" />
      <div class="bg-muted h-4 flex-1 animate-pulse rounded" :style="{ maxWidth: `${40 + ((n * 4) % 10)}%` }" />
      <div class="bg-muted ml-auto h-4 w-14 animate-pulse rounded" />
    </div>
  </div>
</template>

<script lang="ts" setup>
const ROWS = 16;
</script>
