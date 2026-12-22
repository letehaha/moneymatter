<template>
  <div class="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden" aria-hidden="true">
    <div class="flex items-baseline justify-between gap-2">
      <div class="bg-muted h-7 w-28 max-w-full animate-pulse rounded" />
      <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
    </div>

    <div class="flex items-center justify-between gap-2">
      <div class="bg-muted/60 h-3 w-24 animate-pulse rounded" />
      <div class="bg-muted/60 h-3 w-28 animate-pulse rounded" />
    </div>

    <div class="flex h-24 flex-auto items-end gap-1">
      <div
        v-for="(height, i) in BAR_HEIGHTS"
        :key="i"
        class="bg-muted/60 flex-1 animate-pulse rounded-t-xs"
        :style="{ height: `${height}%` }"
      />
    </div>

    <div class="bg-muted h-2 w-full animate-pulse rounded-full" />

    <div class="flex flex-wrap gap-x-3 gap-y-1">
      <div v-for="i in 3" :key="i" class="flex items-center gap-1.5">
        <div class="bg-muted size-2 animate-pulse rounded-xs" />
        <div class="bg-muted/60 h-3 w-16 animate-pulse rounded" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
const BAR_HEIGHTS = [45, 60, 35, 70, 50, 40, 65, 55, 30, 75, 50, 85];
</script>
